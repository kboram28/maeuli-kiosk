"""세션 만료 정리(app/core/session_reaper.py) — 대화 기록 삭제 실패와 로그.
DB·Redis 없이 만료된 세션이 있는 상황을 만들어 확인한다(실제 세션을 끝내지 않기 위해).

PM-018(261116): no_response 로 끝날 때도 AI 대화 정리 결과(성공·대상없음·실패)가
app.ai.runtime.clear_session_threads_and_audit 를 거쳐 audit_log 에 남아야 한다. 그 함수가
부르는 app.core.audit.write_audit 를 가로채서 어떤 결과로 불렸는지로 확인한다(session_reaper
자신이 쓰는 write_audit 는 kiosk_session 종료 기록 쪽이라 따로 가로챈다)."""
import asyncio
import logging
import uuid
from types import SimpleNamespace

import app.core.audit as audit_module
from app.ai import runtime
from app.core import session_reaper


class _FakeDb:
    def __init__(self, rows):
        self.rows = rows

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False

    async def execute(self, _query):
        return SimpleNamespace(scalars=lambda: SimpleNamespace(all=lambda: self.rows))

    async def commit(self):
        pass


def test_cleanup_failure_is_logged_and_other_sessions_still_cleared(monkeypatch, caplog):
    rows = [SimpleNamespace(session_id=uuid.uuid4(), member_id=None) for _ in range(2)]
    first, second = (str(r.session_id) for r in rows)
    cleared = []

    def clear(session_id):
        if session_id == first:
            raise RuntimeError("boom")
        cleared.append(session_id)
        return 1

    async def not_in_redis(_key):
        return 0

    monkeypatch.setattr(session_reaper, "SessionLocal", lambda: _FakeDb(rows))
    monkeypatch.setattr(session_reaper.redis_client, "exists", not_in_redis)
    monkeypatch.setattr(session_reaper, "write_audit", lambda *a, **k: None)
    monkeypatch.setattr(audit_module, "write_audit", lambda *a, **k: None)
    monkeypatch.setattr(runtime, "clear_session_threads", clear)

    with caplog.at_level(logging.INFO):
        count = asyncio.run(session_reaper.reap_once())

    assert count == 2
    assert cleared == [second]   # 첫 세션이 실패해도 다음 세션은 지운다
    messages = [r.getMessage() for r in caplog.records]
    assert f"[session_reaper] sessions_expired count=2 end_reason=no_response sessions={first[:8]},{second[:8]}" in messages
    assert f"[ai_cleanup] thread_cleanup_failed session={first[:8]}" in messages   # [백엔드 수정] 261116 로그 출처가 app.ai.runtime 으로 옮겨짐


def _run_reap_with(session_ids, clear_fn):
    rows = [SimpleNamespace(session_id=sid, member_id=None) for sid in session_ids]
    calls = []

    def capture_write_audit(db, *, stage, actor_type, result, session_id=None, member_id=None,
                             target_type=None, target_id=None, error_code=None, detail=None):
        calls.append({"stage": stage, "result": result, "session_id": session_id,
                      "target_type": target_type, "error_code": error_code, "detail": detail})

    async def not_in_redis(_key):
        return 0

    import pytest
    mp = pytest.MonkeyPatch()
    try:
        mp.setattr(session_reaper, "SessionLocal", lambda: _FakeDb(rows))
        mp.setattr(session_reaper.redis_client, "exists", not_in_redis)
        mp.setattr(session_reaper, "write_audit", lambda *a, **k: None)   # kiosk_session 쪽 기록은 이 시험에서 안 봄
        mp.setattr(audit_module, "write_audit", capture_write_audit)   # ai_conversation 쪽만 가로챈다
        mp.setattr(runtime, "clear_session_threads", clear_fn)
        asyncio.run(session_reaper.reap_once())
    finally:
        mp.undo()
    return [c for c in calls if c["target_type"] == "ai_conversation"]


def test_reap_once_logs_cleanup_success():
    sid = uuid.uuid4()
    calls = _run_reap_with([sid], lambda s: 2)
    assert len(calls) == 1
    assert calls[0]["result"] == "SUCCESS"
    assert calls[0]["session_id"] == sid
    assert calls[0]["detail"] == "threads_cleared=2"


def test_reap_once_logs_cleanup_empty():
    sid = uuid.uuid4()
    calls = _run_reap_with([sid], lambda s: 0)
    assert len(calls) == 1
    assert calls[0]["result"] == "EMPTY"


def test_reap_once_logs_cleanup_failure():
    sid = uuid.uuid4()

    def boom(s):
        raise RuntimeError("checkpointer down")
    calls = _run_reap_with([sid], boom)
    assert len(calls) == 1
    assert calls[0]["result"] == "FAILURE"
    assert calls[0]["error_code"] == "RuntimeError"


def test_reap_once_audit_write_failure_does_not_stop_other_sessions():
    """감사 로그 저장 자체가 실패해도 reap_once 는 예외 없이 끝나고, 다른 세션 처리에 영향 없다."""
    first, second = uuid.uuid4(), uuid.uuid4()
    rows = [SimpleNamespace(session_id=first, member_id=None),
            SimpleNamespace(session_id=second, member_id=None)]
    cleared = []

    def clear(sid):
        cleared.append(sid)
        return 1

    def raising_write_audit(*a, **k):
        raise RuntimeError("db unavailable")

    async def not_in_redis(_key):
        return 0

    import pytest
    mp = pytest.MonkeyPatch()
    try:
        mp.setattr(session_reaper, "SessionLocal", lambda: _FakeDb(rows))
        mp.setattr(session_reaper.redis_client, "exists", not_in_redis)
        mp.setattr(session_reaper, "write_audit", lambda *a, **k: None)
        mp.setattr(audit_module, "write_audit", raising_write_audit)
        mp.setattr(runtime, "clear_session_threads", clear)
        count = asyncio.run(session_reaper.reap_once())   # 여기서 예외가 나면 테스트가 바로 실패한다
    finally:
        mp.undo()

    assert count == 2
    assert cleared == [str(first), str(second)]   # 저장이 매번 실패해도 둘 다 정리는 계속 시도됨
