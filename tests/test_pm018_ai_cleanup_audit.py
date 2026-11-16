"""PM-018 (261116) — 화면 무입력(no_touch, API-SES-05 end_session)·서버 무응답(no_response,
session_reaper) 두 자동 종료 경로 모두 AI 대화 정리 결과를 audit_log 에 남기는지 확인한다.
두 경로가 같은 app.ai.runtime.clear_session_threads_and_audit 를 쓰므로, 그 함수의 분기(성공·
대상없음·실패·감사로그 저장실패)는 직접 호출해서 실제 DB로 확인하고, "같은 세션의 종료 기록과
정리 결과를 짝지어 확인"하는 부분은 실제 종료 API를 한 번 타서 end-to-end로 확인한다."""
import uuid

from sqlalchemy import select

from app.ai import runtime
from app.models.mvp import AuditLog
from tests.conftest import KIOSK, db_run


def _new_session_id(client) -> uuid.UUID:
    """audit_log.session_id 는 kiosk_session 을 참조하는 외래키라, 실제 세션 행을 하나 만들어 쓴다."""
    return uuid.UUID(client.post("/sessions", json={}, headers=KIOSK).json()["session_id"])


def _ai_audit_rows(session_id):
    async def q(s):
        return (await s.execute(
            select(AuditLog).where(AuditLog.session_id == uuid.UUID(str(session_id)),
                                    AuditLog.target_type == "ai_conversation")
        )).scalars().all()
    return db_run(q)


def test_end_session_logs_cleanup_paired_with_session_end(client):
    """실제 종료(API-SES-05, no_touch)를 한 번 타서, 세션 종료 기록과 AI 정리 기록이
    같은 session_id 로 짝지어 확인되는지 본다. 대화를 한 적이 없으니 EMPTY(대상 없음)가 맞다."""
    reg = client.post("/sessions", json={}, headers=KIOSK).json()
    session_id, token = reg["session_id"], reg["session_token"]
    h = {**KIOSK, "Authorization": "Bearer " + token}

    r = client.post(f"/sessions/{session_id}/end", json={"end_reason": "no_touch"}, headers=h)
    assert r.status_code == 200, r.text

    async def q(s):
        rows = (await s.execute(
            select(AuditLog).where(AuditLog.session_id == uuid.UUID(session_id))
        )).scalars().all()
        return {row.target_type: row for row in rows}
    by_type = db_run(q)

    assert "kiosk_session" in by_type and by_type["kiosk_session"].result == "SUCCESS"
    assert "ai_conversation" in by_type
    assert by_type["ai_conversation"].result == "EMPTY"   # 대화를 한 적이 없는 세션
    assert by_type["ai_conversation"].detail == "threads_cleared=0"


def test_clear_session_threads_and_audit_success(client, monkeypatch):
    session_id = _new_session_id(client)
    monkeypatch.setattr(runtime, "clear_session_threads", lambda sid: 3)

    async def run(s):
        await runtime.clear_session_threads_and_audit(s, session_id, None)
    db_run(run)

    rows = _ai_audit_rows(session_id)
    assert len(rows) == 1
    assert rows[0].result == "SUCCESS"
    assert rows[0].detail == "threads_cleared=3"
    assert rows[0].error_code is None


def test_clear_session_threads_and_audit_empty(client, monkeypatch):
    session_id = _new_session_id(client)
    monkeypatch.setattr(runtime, "clear_session_threads", lambda sid: 0)

    async def run(s):
        await runtime.clear_session_threads_and_audit(s, session_id, None)
    db_run(run)

    rows = _ai_audit_rows(session_id)
    assert len(rows) == 1
    assert rows[0].result == "EMPTY"
    assert rows[0].detail == "threads_cleared=0"


def test_clear_session_threads_and_audit_failure_still_records_and_does_not_raise(client, monkeypatch):
    session_id = _new_session_id(client)

    def boom(sid):
        raise RuntimeError("checkpointer down")
    monkeypatch.setattr(runtime, "clear_session_threads", boom)

    async def run(s):
        await runtime.clear_session_threads_and_audit(s, session_id, None)   # 예외가 밖으로 안 나와야 한다
    db_run(run)   # 여기서 예외가 나면 테스트가 바로 실패한다

    rows = _ai_audit_rows(session_id)
    assert len(rows) == 1
    assert rows[0].result == "FAILURE"
    assert rows[0].error_code == "RuntimeError"


def test_clear_session_threads_and_audit_write_failure_does_not_raise(monkeypatch):
    """감사 로그 저장 자체가 실패해도(예: DB 오류) 호출한 쪽은 예외를 받지 않는다 —
    세션 종료 흐름(end_session 응답·session_reaper 의 다음 세션 처리)이 끊기면 안 되기 때문."""
    session_id = uuid.uuid4()
    monkeypatch.setattr(runtime, "clear_session_threads", lambda sid: 1)

    import app.core.audit as audit_module

    def raising_write_audit(*a, **k):
        raise RuntimeError("db unavailable")
    monkeypatch.setattr(audit_module, "write_audit", raising_write_audit)

    async def run(s):
        await runtime.clear_session_threads_and_audit(s, session_id, None)   # 예외 없이 끝나야 한다
    db_run(run)

    # 저장 자체가 실패했으니 이 세션으로는 ai_conversation 행이 안 남는 게 맞다(저장 실패 = 기록 없음)
    assert _ai_audit_rows(session_id) == []
