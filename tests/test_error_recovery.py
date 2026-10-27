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

    out = asyncio.run(ai_api.chat(ai_api.AIChatIn(message=AI_T_006, thread_id="error-recovery"),
                                  authorization=None, x_kiosk_key=None))

    assert out.response == ai_api.DEFAULT_RECOVERY_MESSAGE
    assert out.action == "ERROR_RECOVERED"
    assert out.should_end is False
