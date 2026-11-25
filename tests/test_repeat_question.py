"""[AI 추가] 261120 재질문(「뭐라고?」) — 첫 적용 FE-F50 품앗이 지원 확인 E-08.

PM 기준: 「뭐라고?」「다시 말해 줘」「잘 안 들려」는 질문 반복 요청이다. 지금 유효한 질문을 다시 읽고 새 대답을 받는다.
  - 재질문 턴에는 지원 등록을 부르지 않고, supervisor·Jev 분류도 부르지 않는다 (규칙으로 screen_guard 다음에서 가른다)
  - 같은 내용이면 같은 질문, 날짜·시간이 바뀌었으면 최신 내용으로 다시 묻는다
  - 마감·삭제·이미 지원함이면 옛 질문을 되살리지 않는다
  - 화면·대상·행동이 다르면 재질문으로 보지 않는다 (supervisor 로)
"""
import copy

import pytest

from app.ai import graph
from app.ai.nodes import pumasi as pm
from app.ai.nodes import supervisor as sv
from tests.test_pumasi_fast_path import kiosk, MEMBER  # noqa: F401  (kiosk 는 fixture)


def say_on(kiosk, text, screen="E-08", record_id=None, **jev_answers):  # 화면을 실어 보내는 한 턴 (/api/ai/chat 의 screen_context)
    kiosk.jev.answers = jev_answers
    kiosk.jev.calls.clear()
    return graph.app.invoke(
        {"input_mode": "TEXT", "user_message": text, "member_id": MEMBER, "session_token": "token", "response": "",
         "screen_context": {"screen": screen, "record_id": record_id}},
        config={"configurable": {"thread_id": kiosk.thread}},
    )

def ask_apply(kiosk):  # 「고추 거 보여줘」 -> 「나도 참여할게」 -> E-08 「'고추밭 고추 따기' 품앗이에 지원하시겠어요?」
    kiosk.say("고추 거 보여줘", route="PUMASI_LIST")
    out = kiosk.say("나도 참여할게")
    assert out["action"] == "pumasi_apply_confirm"
    return out

def latest_list(**changes):  # 모의 목록에서 고추 따기(HR002)만 바꾼 「지금 목록」
    items = copy.deepcopy(pm.MOCK_PUMASI_HELP_REQUEST_LIST)
    for item in items:
        if item["help_request_id"] == "HR002":
            item.update(changes)
    return items


# 1. 재질문 판정 (말)
@pytest.mark.parametrize("text", [
    "뭐라고?", "뭐?", "뭣이여?", "뭐라고요", "어 뭐라고?", "다시 말해 줘", "다시 한번 말해 주세요",
    "잘 못 들었는데", "잘 못 들었어요", "잘 안 들려", "안 들려요",
])
def test_repeat_ask_words(text):
    assert sv.is_repeat_ask(text)

@pytest.mark.parametrize("text", [
    "뭐 준비해야 해?", "우유 다시 담아 줘", "다시 보여줘", "응", "네?", "아니", "소리 키워줘", "뭐 하는 건데?",
    "다시", "다시요", "다시 한번", "한번 더",  # [AI 추가] 261124 뜻이 여러 개(E-08 [다시 보기]일 수 있음) -> 규칙으로 가로채지 않고 분류기가 판단
])
def test_not_repeat_ask_words(text):  # 새 요청·대답은 기존 흐름으로
    assert not sv.is_repeat_ask(text)


# 2. 그래프: 같은 질문을 다시 읽고, 그 뒤 「응」 한 번에 지원 1건
@pytest.mark.parametrize("text", ["뭣이여?", "뭐라고?", "다시 말해 줘", "잘 못 들었는데", "잘 안 들려"])
def test_repeat_ask_reads_same_question_then_yes_applies_once(kiosk, text):
    first = ask_apply(kiosk)
    before = len(pm.MOCK_PUMASI_HELP_APPLICATION)
    supervisor_calls = len(kiosk.supervisor.calls)

    out = say_on(kiosk, text)  # Jev 답을 주지 않음 -> 분류를 부르면 실패
    assert out["action"] == "pumasi_apply_confirm"
    assert out["response"] == first["response"]
    assert out["last_question"]["text"] == first["response"] and out["last_question"]["screen"] == "E-08"
    assert len(kiosk.supervisor.calls) == supervisor_calls and kiosk.jev.calls == []
    assert len(pm.MOCK_PUMASI_HELP_APPLICATION) == before  # 재질문 턴에는 등록 0건

    out = say_on(kiosk, "응", apply_confirm="confirm")
    assert out["action"] == "PUMASI_APPLY_COMPLETED"
    assert out["last_question"] is None
    assert len(pm.MOCK_PUMASI_HELP_APPLICATION) == before + 1  # 새 승인 뒤 지원 1건

def test_repeat_ask_twice_still_waits(kiosk):
    first = ask_apply(kiosk)
    say_on(kiosk, "뭐라고?")
    out = say_on(kiosk, "잘 안 들려")
    assert out["action"] == "pumasi_apply_confirm" and out["response"] == first["response"]

def test_question_records_last_question(kiosk):
    out = ask_apply(kiosk)
    question = out["last_question"]
    assert question["action"] == "pumasi_apply_confirm" and question["target_id"] == "HR002"
    assert question["target_version"] == 1 and question["content"]["place"] == "마을 동쪽 고추밭"


# 3. 최신 내용 확인
def test_repeat_ask_after_time_change_asks_latest(kiosk, monkeypatch):
    first = ask_apply(kiosk)
    monkeypatch.setattr(pm, "fetch_pumasi_list", lambda: latest_list(start_time="09:00", end_time="11:00", request_version=2))
    out = say_on(kiosk, "뭐라고?")
    assert out["action"] == "pumasi_apply_confirm"
    assert out["response"] != first["response"] and "9시" in out["response"]
    assert out["last_question"]["target_version"] == 2 and out["selected_pumasi"]["request_version"] == 2

@pytest.mark.parametrize("changes", [
    {"applied_count": 4},  # 자리가 다 참
    {"request_status": {"code": "CLOSED", "label": "마감"}},
])
def test_repeat_ask_when_not_available_does_not_revive(kiosk, monkeypatch, changes):
    ask_apply(kiosk)
    monkeypatch.setattr(pm, "fetch_pumasi_list", lambda: latest_list(**changes))
    out = say_on(kiosk, "뭐라고?")
    assert out["action"] == "pumasi_apply_selection" and out["last_question"] is None and out["selected_pumasi"] is None

def test_repeat_ask_when_deleted_does_not_revive(kiosk, monkeypatch):
    ask_apply(kiosk)
    monkeypatch.setattr(pm, "fetch_pumasi_list", lambda: [i for i in latest_list() if i["help_request_id"] != "HR002"])
    out = say_on(kiosk, "뭐라고?")
    assert out["action"] == "pumasi_apply_selection" and out["last_question"] is None

def test_repeat_ask_after_touch_apply_is_duplicate(kiosk, monkeypatch):  # 질문 뒤 화면에서 [신청하기]를 누름
    ask_apply(kiosk)
    monkeypatch.setattr(pm, "fetch_pumasi_list", lambda: latest_list(my_application_status={"code": "APPLIED", "label": "지원함"}))
    out = say_on(kiosk, "뭐라고?")
    assert out["action"] == "PUMASI_APPLY_DUPLICATE" and out["last_question"] is None

def test_repeat_ask_when_list_unavailable_asks_same(kiosk, monkeypatch):  # 목록을 못 받으면 지난 질문으로 (등록 때 서버가 다시 확인)
    first = ask_apply(kiosk)
    def broken():
        raise RuntimeError("backend down")
    monkeypatch.setattr(pm, "fetch_pumasi_list", broken)
    out = say_on(kiosk, "뭐라고?")
    assert out["action"] == "pumasi_apply_confirm" and out["response"] == first["response"]

def test_repeat_ask_with_other_target_on_screen_asks_that_target(kiosk):  # 화면이 다른 모집(HR001)을 띄우고 있음
    ask_apply(kiosk)
    out = say_on(kiosk, "뭐라고?", record_id="HR001")
    assert out["action"] == "pumasi_apply_confirm" and "마을회관 화단 잡초 뽑기" in out["response"]
    assert out["last_question"]["target_id"] == "HR001"

def test_repeat_ask_with_unknown_record_id_keeps_target(kiosk):  # record_id 가 품앗이 ID 가 아니면 무시
    first = ask_apply(kiosk)
    out = say_on(kiosk, "뭐라고?", record_id="something-else")
    assert out["response"] == first["response"]


# 4. 이미 지원한 품앗이는 처음부터 묻지 않는다 (「이미 신청한 내용이에요」 화면인데 「지원하시겠어요?」를 묻던 문제)
def test_first_question_for_applied_pumasi_is_duplicate(kiosk, monkeypatch):
    monkeypatch.setattr(pm, "fetch_pumasi_list", lambda: latest_list(my_application_status={"code": "APPLIED", "label": "지원함"}))
    kiosk.say("고추 거 보여줘", route="PUMASI_LIST")
    out = kiosk.say("나도 참여할게")
    assert out["action"] == "PUMASI_APPLY_DUPLICATE" and out["last_question"] is None


# 5. 재질문으로 보지 않는 경우 (라우팅 함수만 본다: 상태를 바꾸지 않고 갈 곳만 정함)
QUESTION = {"action": "pumasi_apply_confirm", "screen": "E-08", "target_id": "HR002", "text": "…지원하시겠어요?"}

def waiting_state(**changes):
    state = {"user_message": "뭐라고?", "action": "pumasi_apply_confirm", "last_question": dict(QUESTION),
             "selected_pumasi": {"help_request_id": "HR002"}, "screen_context": {"screen": "E-08"}}
    state.update(changes)
    return state

def test_route_repeat_when_question_is_valid():
    assert sv.route_after_screen_guard(waiting_state()) == "confirm_pumasi_apply"

@pytest.mark.parametrize("changes", [
    {"user_message": "응"},                                      # 재질문이 아님
    {"last_question": None},                                     # 질문 스냅샷이 없음 (옛 대화 기록 포함)
    {"action": "pumasi_apply_selection"},                        # 이미 다른 단계
    {"action": "market_order_missing_info"},                     # 아직 연결하지 않은 질문
    {"screen_context": {"screen": "A-01"}},                      # 다른 화면
    {"screen_context": None},                                    # 화면을 모름
    {"selected_pumasi": {"help_request_id": "HR001"}},           # 대상이 다름
    {"last_question": {**QUESTION, "action": "pumasi_cancel_confirm"}},
])
def test_route_to_supervisor_when_question_is_not_valid(changes):
    assert sv.route_after_screen_guard(waiting_state(**changes)) == "supervisor"

def test_leaving_screen_clears_last_question():  # 화면 이탈: screen_guard 가 기다리던 질문과 함께 지운다 -> 늦은 「뭐라고?」「응」도 되살리지 않음
    out = sv.screen_guard_node(waiting_state(screen_context={"screen": "A-01"}))
    assert out["last_question"] is None and out["action"] is None

def test_end_session_clears_last_question():
    assert sv.end_session_node({})["last_question"] is None


# 6. [AI 추가] 261124 FE 요청 ② — E-08 에 버튼으로 들어옴 (AI 가 물은 기록 없음). 요청에 함께 온 화면 정보로 알아본다
@pytest.mark.parametrize("text", ["뭐라고?", "다시 말해 줘", "잘 안 들려"])
def test_button_entry_repeat_reads_screen_question(kiosk, text):
    before = len(pm.MOCK_PUMASI_HELP_APPLICATION)
    out = say_on(kiosk, text, record_id="HR002")  # 이 대화에서 처음 하는 말
    assert out["action"] == "pumasi_apply_confirm"
    assert out["response"].startswith("'고추밭 고추 따기' 품앗이에 지원하시겠어요?")
    assert "날짜:" in out["response"] and "시간:" in out["response"] and "장소: 마을 동쪽 고추밭" in out["response"]
    assert out["last_question"]["target_id"] == "HR002" and out["last_question"]["text"] == out["response"]
    assert kiosk.supervisor.calls == [] and kiosk.jev.calls == []  # 「메뉴를 골라 주세요」(no_context)로 가지 않음
    assert len(pm.MOCK_PUMASI_HELP_APPLICATION) == before  # 재질문만으로 신청 안 함

def test_button_entry_repeat_then_yes_applies_once(kiosk):
    before = len(pm.MOCK_PUMASI_HELP_APPLICATION)
    say_on(kiosk, "뭐라고?", record_id="HR002")
    out = say_on(kiosk, "응", record_id="HR002", apply_confirm="confirm")
    assert out["action"] == "PUMASI_APPLY_COMPLETED"
    assert len(pm.MOCK_PUMASI_HELP_APPLICATION) == before + 1

def test_button_entry_after_market_talk_stays_pumasi():  # 앞 대화(공동구매 계란)가 남아 있어도 장터로 가지 않음
    state = {"user_message": "뭐라고?", "action": "market_order_missing_info", "active_flow": "market",
             "screen_context": {"screen": "E-08", "record_id": "HR002"}}
    out = sv.screen_guard_node(state)
    assert out["action"] == "pumasi_apply_confirm" and out["active_flow"] == "pumasi"
    assert sv.route_after_screen_guard({**state, **out}) == "confirm_pumasi_apply"

@pytest.mark.parametrize("changes", [
    {"screen_context": {"screen": "E-07", "record_id": "HR002"}},    # E-08 이 아님
    {"screen_context": {"screen": "E-08", "record_id": None}},       # 모집 ID 를 안 보냄
])
def test_button_entry_not_recognized(changes):
    state = {"user_message": "뭐라고?", "screen_context": {"screen": "E-08", "record_id": "HR002"}, **changes}
    assert sv.question_on_screen(state) == {}

def test_button_entry_with_gone_record(kiosk):  # 화면의 모집이 목록에 없음 (삭제 등)
    out = say_on(kiosk, "뭐라고?", record_id="HR999")
    assert out["action"] == "pumasi_apply_selection" and out["last_question"] is None

def test_button_entry_when_list_unavailable(kiosk, monkeypatch):  # ID 만 알고 글 내용이 없음 -> 다시 말해 달라고 하고 E-08 유지
    def broken():
        raise RuntimeError("backend down")
    monkeypatch.setattr(pm, "fetch_pumasi_list", broken)
    out = say_on(kiosk, "뭐라고?", record_id="HR002")
    assert out["action"] == "pumasi_apply_confirm" and "불러오지 못했어요" in out["response"]


# 7. [AI 추가] 261124 정규식에 없는 재질문은 분류기(apply_confirm 의 repeat)가 뜻으로 알아듣는다
@pytest.mark.parametrize("text", ["뭐라 했노?", "귀가 어두워서 못 들었어", "다시 좀 얘기해 봐"])
def test_unlisted_repeat_reads_question_again(kiosk, text):
    first = ask_apply(kiosk)
    before = len(pm.MOCK_PUMASI_HELP_APPLICATION)
    out = say_on(kiosk, text, apply_confirm="repeat")
    assert out["action"] == "pumasi_apply_confirm" and out["response"] == first["response"]
    assert out["pumasi_apply_confirm"] is None and out["last_question"]["text"] == first["response"]
    assert len(pm.MOCK_PUMASI_HELP_APPLICATION) == before  # 재질문만으로 신청 안 함

    out = say_on(kiosk, "응", apply_confirm="confirm")  # 다시 들은 뒤 승낙하면 지원 1건
    assert out["action"] == "PUMASI_APPLY_COMPLETED"
    assert len(pm.MOCK_PUMASI_HELP_APPLICATION) == before + 1

def test_bare_again_goes_to_classifier_not_repeat(kiosk):  # E-08 에서 「다시」 -> 분류기가 다시 보기(reject)로 보면 목록으로
    ask_apply(kiosk)
    before = len(pm.MOCK_PUMASI_HELP_APPLICATION)
    out = say_on(kiosk, "다시", apply_confirm="reject")
    assert out["action"] == "pumasi_apply_selection"
    assert len(pm.MOCK_PUMASI_HELP_APPLICATION) == before


# 8. [AI 추가] 261124 E-08 은 화면 자체가 질문이다: 버튼 진입이어도 모든 말을 「지원하시겠어요?」의 대답으로 본다
@pytest.mark.parametrize("text", ["응", "신청할게", "뭐라 했노?"])
def test_button_entry_any_answer_fills_question(text):
    state = {"user_message": text, "screen_context": {"screen": "E-08", "record_id": "HR002"}}
    out = sv.question_on_screen(state)
    assert out["action"] == "pumasi_apply_confirm" and out["selected_pumasi"]["help_request_id"] == "HR002"

def test_button_entry_unlisted_repeat_reads_question(kiosk):  # 정규식에 없는 재질문 -> 분류기 repeat -> 확인 질문 (신청 안 함)
    before = len(pm.MOCK_PUMASI_HELP_APPLICATION)
    out = say_on(kiosk, "뭐라 했노?", record_id="HR002", apply_confirm="repeat")
    assert out["action"] == "pumasi_apply_confirm"
    assert out["response"].startswith("'고추밭 고추 따기' 품앗이에 지원하시겠어요?") and "장소:" in out["response"]
    assert len(pm.MOCK_PUMASI_HELP_APPLICATION) == before

def test_button_entry_yes_applies(kiosk):  # 화면의 [신청하기]와 같은 대답
    before = len(pm.MOCK_PUMASI_HELP_APPLICATION)
    out = say_on(kiosk, "응", record_id="HR002", apply_confirm="confirm")
    assert out["action"] == "PUMASI_APPLY_COMPLETED"
    assert len(pm.MOCK_PUMASI_HELP_APPLICATION) == before + 1

def test_button_entry_see_others(kiosk):  # 「다시」 -> 다시 보기 (신청 안 함)
    before = len(pm.MOCK_PUMASI_HELP_APPLICATION)
    out = say_on(kiosk, "다시", record_id="HR002", apply_confirm="reject")
    assert out["action"] == "pumasi_apply_selection"
    assert len(pm.MOCK_PUMASI_HELP_APPLICATION) == before
