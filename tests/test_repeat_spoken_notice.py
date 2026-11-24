"""[AI 추가] 261123 재질문(「뭐라고?」) — 공지 상세(C-02)에서 방금 읽어 준 답을 다시 읽기.

  - 저장해 둔 답(last_spoken)을 그대로 읽는다: RAG LLM·검색 LLM·supervisor 분류(Jev)를 다시 부르지 않는다
  - 응답은 kiosk_command REPEAT_ANSWER (이번 턴만). 저장된 action·보던 공지는 그대로 -> 다음 질문도 그 공지로
  - 그 화면·공지를 떠나면 지운다. 읽어 준 답이 없으면(버튼으로 들어옴) 「무엇을 다시 묻고 싶으신가요?」
  - 첫 적용은 C-02 만 (다른 화면의 「뭐라고?」는 지금처럼 supervisor 로)
"""
from types import SimpleNamespace

import pytest

from app.ai.nodes import supervisor as sv
from tests.test_notice_fast_path import kiosk, select_first_head_notice  # noqa: F401  (kiosk 는 fixture)


def on_detail(notice: dict, version_no=None) -> dict:  # 그 공지 상세(C-02)를 띄운 화면 (/api/ai/chat 의 screen_context)
    return {"screen": "C-02", "record_id": notice["noticeId"], "version_no": version_no or notice["versionNo"]}

def no_llm_or_jev(kiosk):  # 재질문 턴은 분류·검색·RAG 를 하나도 부르지 않는다
    return kiosk.jev.calls == [] and kiosk.followup.calls == [] and kiosk.parser.calls == 0 and kiosk.rag.calls == 0

@pytest.fixture
def counted_jev(kiosk):  # supervisor 분류(Jev)를 부른 횟수를 센다 (StubJev 는 호출을 calls 에 쌓는다)
    kiosk.jev.calls.clear()
    return kiosk


# 1. 상세 답변을 저장하고, 「뭐라고?」에 그대로 다시 읽기
@pytest.mark.parametrize("text", ["뭐라고?", "잘 못 들었어", "다시 말해줘"])
def test_repeat_reads_saved_answer_without_llm(counted_jev, text):
    kiosk = counted_jev
    notice = select_first_head_notice(kiosk)
    kiosk.rag.results.append(SimpleNamespace(content="쉬운 설명"))
    answered = kiosk.say("쉽게 설명해줘", screen_context=on_detail(notice))
    assert kiosk.rag.calls == 1 and answered["response"] == "쉬운 설명"
    assert answered["last_spoken"]["target_id"] == notice["noticeId"] and answered["last_spoken"]["screen"] == "C-02"

    kiosk.jev.calls.clear()
    out = kiosk.say(text, screen_context=on_detail(notice))  # 남은 RAG 결과가 없음 -> 부르면 실패
    assert no_llm_or_jev(kiosk)
    assert out["response"] == "쉬운 설명" and out["kiosk_command"] == "REPEAT_ANSWER"
    assert out["action"] == "SHOW_NOTICE_ANSWER" and out["current_notice_id"] == notice["noticeId"]  # 진행 단계·보던 공지 그대로

def test_repeat_twice_reads_same(kiosk):
    notice = select_first_head_notice(kiosk)
    first = kiosk.say("뭐라고?", screen_context=on_detail(notice))
    again = kiosk.say("다시 말해줘", screen_context=on_detail(notice))
    assert first["response"] == again["response"] and again["kiosk_command"] == "REPEAT_ANSWER"

def test_new_answer_replaces_saved(kiosk):  # 항상 마지막 답 하나만
    notice = select_first_head_notice(kiosk)
    kiosk.rag.results.append(SimpleNamespace(content="두 번째 답"))
    kiosk.say("쉽게 설명해줘", screen_context=on_detail(notice))
    assert kiosk.say("뭐라고?", screen_context=on_detail(notice))["response"] == "두 번째 답"


# 2. 읽어 준 답이 없거나 다른 공지면 옛 답을 읽지 않는다
def test_button_entry_without_answer_asks_what(kiosk):  # 버튼으로 상세에 들어와 바로 「뭐라고?」 (AI 가 읽어 준 답 없음)
    out = kiosk.say("뭐라고?", screen_context={"screen": "C-02", "record_id": "N-ANY", "version_no": 1})
    assert no_llm_or_jev(kiosk)
    assert out["response"] == sv.REPEAT_NOTHING_MESSAGE and out["kiosk_command"] == "REPEAT_ANSWER"

def test_other_notice_on_screen_does_not_read_old_answer(kiosk):  # 답을 들은 뒤 터치로 다른 공지를 열었다
    select_first_head_notice(kiosk)
    out = kiosk.say("뭐라고?", screen_context={"screen": "C-02", "record_id": "N-OTHER", "version_no": 1})
    assert out["response"] == sv.REPEAT_NOTHING_MESSAGE and out["last_spoken"] is None

def test_changed_version_does_not_read_old_answer(kiosk):  # 공지가 고쳐져 화면이 새 버전을 띄움
    notice = select_first_head_notice(kiosk)
    out = kiosk.say("뭐라고?", screen_context=on_detail(notice, version_no=notice["versionNo"] + 1))
    assert out["response"] == sv.REPEAT_NOTHING_MESSAGE


# 3. 화면 이탈·적용 범위 (라우팅·screen_guard 만 본다)
SPOKEN = {"screen": "C-02", "target_id": "N1", "version_no": 2, "response": "답", "speech": None}

def spoken_state(**changes):
    state = {"user_message": "뭐라고?", "action": "SHOW_NOTICE_ANSWER", "last_spoken": dict(SPOKEN),
             "screen_context": {"screen": "C-02", "record_id": "N1", "version_no": 2}}
    state.update(changes)
    return state

def test_route_repeat_on_c02():
    assert sv.route_after_screen_guard(spoken_state()) == "repeat_spoken"

@pytest.mark.parametrize("changes", [
    {"user_message": "모집 인원은 몇 명이래?"},          # 새 질문 -> 지금처럼 공지 질문으로
    {"user_message": "뭐 준비해야 해?"},
    {"screen_context": {"screen": "C-03", "record_id": "N1"}},  # 아직 적용하지 않은 화면
    {"screen_context": {"screen": "C-01"}},
    {"screen_context": None},
])
def test_route_to_supervisor_outside_scope(changes):
    assert sv.route_after_screen_guard(spoken_state(**changes)) == "supervisor"

@pytest.mark.parametrize("screen_context", [
    {"screen": "C-01"},                                  # 목록으로 나감
    {"screen": "A-01"},                                  # 홈
    {"screen": "C-02", "record_id": "N2", "version_no": 1},  # 다른 공지
    None,                                                # 화면을 모름
])
def test_leaving_detail_clears_last_spoken(screen_context):
    assert sv.screen_guard_node(spoken_state(screen_context=screen_context))["last_spoken"] is None

def test_staying_on_detail_keeps_last_spoken():
    assert "last_spoken" not in sv.screen_guard_node(spoken_state())  # 안 지움 (상태에 그대로)

def test_pumasi_repeat_still_first():  # E-08 품앗이 재질문은 그대로 (C-02 가 아니므로 겹치지 않음)
    state = {"user_message": "뭐라고?", "action": "pumasi_apply_confirm", "selected_pumasi": {"help_request_id": "HR002"},
             "last_question": {"action": "pumasi_apply_confirm", "screen": "E-08", "target_id": "HR002"},
             "screen_context": {"screen": "E-08"}, "last_spoken": dict(SPOKEN)}
    assert sv.route_after_screen_guard(state) == "confirm_pumasi_apply"


# 4. 복지 상세(W-02) — 공지 상세와 같은 규칙. 복지 사업은 버전이 없어 사업 ID 만 대조한다
from app.ai.nodes import notice as nt  # noqa: E402
from tests.test_notice_fast_path import welfare  # noqa: E402,F401  (welfare 는 fixture)

def on_welfare(program_id: str) -> dict:
    return {"screen": "W-02", "record_id": program_id}

def test_welfare_detail_repeat_reads_saved_answer(kiosk, welfare):
    kiosk.say("복지 공지 보여줘")
    opened = kiosk.say("1번 자세히")
    assert opened["last_spoken"] == {"screen": "W-02", "target_id": welfare[0], "version_no": None,
                                     "response": opened["response"], "speech": None}

    kiosk.jev.calls.clear()
    out = kiosk.say("뭐라고?", screen_context=on_welfare(welfare[0]))
    assert no_llm_or_jev(kiosk)
    assert out["response"] == opened["response"] and out["kiosk_command"] == "REPEAT_ANSWER"
    assert out["action"] == "SHOW_WELFARE_ANSWER" and out["current_welfare_program_id"] == welfare[0]

def test_welfare_other_program_on_screen_asks_what(kiosk, welfare):  # 답을 들은 뒤 터치로 다른 사업을 열었다
    kiosk.say("복지 공지 보여줘")
    kiosk.say("1번 자세히")
    out = kiosk.say("다시 말해줘", screen_context=on_welfare(welfare[1]))
    assert out["response"] == sv.REPEAT_NOTHING_MESSAGE and out["last_spoken"] is None

def test_welfare_question_answer_is_saved():  # 복지 상세 질문(RAG)의 답이 다시 읽을 답이 된다
    program = {"programId": "wp1", "title": "제목", "readSentences": ["읽기 문장"]}
    out = nt.welfare_answer(program, {}, "네, 신청할 수 있어요.")
    assert out["response"] == out["last_spoken"]["response"] == "네, 신청할 수 있어요."
    assert nt.welfare_answer(program, {})["last_spoken"]["response"] == "읽기 문장"  # 답이 없으면 읽기 문장

def test_route_repeat_on_w02():
    state = {"user_message": "뭐라고?", "screen_context": on_welfare("wp1")}
    assert sv.route_after_screen_guard(state) == "repeat_spoken"
