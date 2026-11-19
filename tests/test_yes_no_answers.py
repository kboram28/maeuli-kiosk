"""[AI 추가] 261119 FE 요청 2번 ② — 「응·아니」 한 단어만 와도 확인 질문(YES_NO_ACTIONS)이 confirm/reject 로 처리되는지.

응·아니는 규칙이 아니라 Jev 가 판단하므로 실제 분류기를 부른다. 돈이 드는 호출이라 평소에는 건너뛴다:
  docker compose exec -e RUN_LIVE_JEV=1 api python -m pytest tests/test_yes_no_answers.py
두 단계를 본다.
  1. supervisor: 「응」「아니」가 종료·다른 기능으로 빠지지 않고 하던 기능 노드로 가는지
  2. 그 노드의 확인 분류: 「응」은 confirm, 「아니」는 confirm 이 아닌 값(그만두기·틀렸다 등)인지
"""
import os

import pytest

from app.ai.nodes import market as mk
from app.ai.nodes import member_request as mr
from app.ai.nodes import pumasi as pm
from app.ai.nodes import supervisor as sv
from app.api.ai import YES_NO_ACTIONS

LIVE = pytest.mark.skipif(os.environ.get("RUN_LIVE_JEV") != "1", reason="실제 Jev 호출 (RUN_LIVE_JEV=1 일 때만)")

# action -> (하던 기능, 그 질문을 띄우는 화면, 노드의 확인 분류, 「아니」로 받아들이는 값)
#   「아니」 값: 정보 수정·후기는 「아니」를 「요약이 틀렸다(wrong)」로 받도록 설계했다 (member_request.py). 모집 등록은 망설임(hold)도 등록하지 않는다
CASES = {
    "pumasi_apply_confirm": ("pumasi", "E-08",
                             lambda t: pm.classify_pumasi_choice("apply_confirm", pm.PUMASI_APPLY_CONFIRM_CHOICE, {"user_message": t}),
                             {"reject"}),
    "pumasi_request_confirm": ("pumasi", "E-04",
                               lambda t: pm.classify_pumasi_choice("request_confirm", pm.PUMASI_REQUEST_CONFIRM_CHOICE, {"user_message": t}),
                               {"reject", "hold"}),
    "pumasi_cancel_confirm": ("pumasi", "E-10",
                              lambda t: pm.classify_pumasi_choice("cancel_confirm", pm.PUMASI_CANCEL_CONFIRM_CHOICE, {"user_message": t}),
                              {"reject"}),
    "market_confirm": ("market", "D-02",
                       lambda t: mk.classify_market_choice("confirm", mk.MARKET_CONFIRM_CHOICE, {"user_message": t}),
                       {"reject"}),
    "market_cancel_confirm": ("market", "D-06",
                              lambda t: mk.classify_market_choice("cancel_confirm", mk.MARKET_CANCEL_CONFIRM_CHOICE,
                                                                  {"user_message": t, "cancel_target": "우유 1팩"}),
                              {"reject"}),
    "market_edit_confirm": ("market", "D-06",
                            lambda t: mk.classify_market_choice("edit_confirm", mk.MARKET_EDIT_CONFIRM_CHOICE,
                                                                {"user_message": t, "edit_target": "우유 1팩 -> 2팩"}),
                            {"reject"}),
    "info_change_confirm": ("member_request", None,
                            lambda t: mr.classify_member_request_choice("confirm", mr.INFO_CHANGE_CONFIRM_CHOICE, {"user_message": t}),
                            {"wrong", "reject"}),
    "feedback_confirm": ("member_request", None,
                         lambda t: mr.classify_member_request_choice("feedback_confirm", mr.FEEDBACK_CONFIRM_CHOICE, {"user_message": t}),
                         {"wrong", "reject"}),
}

YES_WORDS = ["응", "네"]
NO_WORDS = ["아니", "아니요"]


def test_cases_cover_yes_no_actions():  # awaiting_answer 를 켜는 action 은 모두 여기서 시험한다
    assert set(CASES) == YES_NO_ACTIONS


def ask_supervisor(action: str, text: str) -> str:
    flow, screen, _, _ = CASES[action]
    out = sv.supervisor_node({
        "user_message": text, "action": action, "active_flow": flow,
        "screen_context": {"screen": screen} if screen else None,
    })
    return out["selected_agent"]


@LIVE
@pytest.mark.parametrize("text", YES_WORDS + NO_WORDS)
@pytest.mark.parametrize("action", sorted(CASES))
def test_supervisor_keeps_answer_in_flow(action, text):
    assert ask_supervisor(action, text) == CASES[action][0]


@LIVE
@pytest.mark.parametrize("text", YES_WORDS)
@pytest.mark.parametrize("action", sorted(CASES))
def test_yes_is_confirm(action, text):
    assert CASES[action][2](text) == "confirm"


@LIVE
@pytest.mark.parametrize("text", NO_WORDS)
@pytest.mark.parametrize("action", sorted(CASES))
def test_no_is_not_confirm(action, text):
    assert CASES[action][2](text) in CASES[action][3]
