"""처리 못 한 오류 뒤 복구 — 대화를 끊지 않고 진행 중이던 기능 상태를 비운다 (AI-T-006). [AI 추가] 261027

서버·DB 없이 실제 LangGraph 를 돌린다:
  docker compose exec api python -m pytest tests/test_error_recovery.py
"""
import asyncio

from app.ai import graph
from app.ai.nodes import pumasi as pm
from app.ai.runtime import reset_flow_after_error
from app.api import ai as ai_api
from tests.test_pumasi_fast_path import AI_T_006, AI_T_006_INFO, kiosk  # noqa: F401 (fixture)


def test_reset_clears_pumasi_request_in_progress(kiosk):
    kiosk.request_info.results = [pm.PumasiRequestInfo(**AI_T_006_INFO)]
    out = kiosk.say(AI_T_006, route="PUMASI_REQUEST")
    assert out["action"] == "PUMASI_REQUEST_COLLECTING"

    assert reset_flow_after_error(kiosk.thread) == "pumasi"

    values = graph.app.get_state({"configurable": {"thread_id": kiosk.thread}}).values
    assert values["active_flow"] is None
    assert values["pumasi_request_state"] is None
    assert values["pumasi_missing_fields"] == []
    assert values["action"] is None


def test_reset_on_empty_thread_does_not_raise():
    assert reset_flow_after_error("error-recovery-empty-thread") is None


def test_chat_returns_recovery_reply_instead_of_500(monkeypatch):
    def broken_chat_once(**kwargs):
        raise TypeError("can only join an iterable")

    monkeypatch.setattr(ai_api, "chat_once", broken_chat_once)
    monkeypatch.setattr(ai_api, "write_turn", lambda *a, **kw: None)

    # [백엔드 수정] 261222 — 보안 점검 C 로 /ai/chat 은 세션이 있어야 한다. 이 테스트는 서버·DB 없이 돌리므로
    # 세션 조회와 호출 제한만 가짜로 바꾸고, "오류 뒤 500 대신 복구 응답" 이라는 원래 목적은 그대로 확인한다.
    async def fake_session(authorization, x_kiosk_key):
        return {"session_id": "error-recovery-session", "device_id": "test-device",
                "member_id": None, "token": "test-token"}

    async def no_rate_limit(device_id):
        return None

    monkeypatch.setattr(ai_api, "get_session_by_token", fake_session)
    monkeypatch.setattr(ai_api, "_check_chat_rate", no_rate_limit)

    out = asyncio.run(ai_api.chat(ai_api.AIChatIn(message=AI_T_006, thread_id="error-recovery"),
                                  authorization="Bearer test-token", x_kiosk_key="test-key"))

    assert out.response == ai_api.DEFAULT_RECOVERY_MESSAGE
    assert out.action == "ERROR_RECOVERED"
    assert out.should_end is False
