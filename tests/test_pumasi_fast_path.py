"""품앗이 fast path — Python 으로 정해지는 경우는 품앗이 안에서 GPT 를 부르지 않는다. [AI 추가] 261012

서버·DB 없이 실제 LangGraph 를 돌린다. Jev·GPT 는 가짜로 바꾸고 호출 횟수를 센다:
  docker compose exec api python -m pytest tests/test_pumasi_fast_path.py
"""
import copy
import uuid
from datetime import datetime, timedelta  # [AI 수정] 261104 datetime: 오늘 날짜를 고정하는 테스트
from types import SimpleNamespace

import pytest

from app.ai import graph
from app.ai.nodes import pumasi as pm
from app.ai.services import korean_dates  # [AI 추가] 261111
from app.ai.nodes import supervisor as sv
from app.ai.services.list_filter import korean_day

MEMBER = "member-1"


class StubJev:
    """TypeSafeClassifier 대신. answers[tag] 가 없으면 그 분류를 부르면 안 된다는 뜻이다."""
    def __init__(self, **answers):
        self.answers = answers
        self.calls: list[str] = []

    def invoke(self, request):
        (tag, _), = request["questions"].items()
        self.calls.append(tag)
        if tag not in self.answers:
            raise AssertionError(f"Jev '{tag}' 를 부르면 안 된다")
        choice = self.answers[tag]
        return SimpleNamespace(choices={tag: SimpleNamespace(choice=choice, confidence=1.0, probabilities={choice: 1.0})})


class StubLLM:
    """GPT structured output 대신. results 를 차례로 돌려주고, 없으면 부르면 안 된다는 뜻이다."""
    def __init__(self, name):
        self.name = name
        self.results: list = []
        self.calls = 0

    def invoke(self, messages):
        self.calls += 1
        if not self.results:
            raise AssertionError(f"{self.name} 을 부르면 안 된다")
        return self.results.pop(0)


@pytest.fixture
def kiosk(monkeypatch):
    s = SimpleNamespace(
        supervisor=StubJev(route="pumasi"),
        jev=StubJev(),
        request_info=StubLLM("PumasiRequestInfo"),
        list_filter=StubLLM("PumasiListFilter"),
        thread=f"pumasi-fast-{uuid.uuid4().hex[:8]}",
    )
    monkeypatch.setattr(sv, "supervisor_classifier", s.supervisor)
    monkeypatch.setattr(pm, "pumasi_classifier", s.jev)
    monkeypatch.setattr(pm, "pumasi_request_info_model", s.request_info)
    monkeypatch.setattr(pm, "pumasi_list_filter_model", s.list_filter)
    # 품앗이의 나머지 GPT 호출(지원 대상 판단, 취소 대상 판단)도 세어 둔다 [AI 추가] 261012
    s.apply_decision = StubLLM("PumasiApplyDecision")
    s.cancel_select = StubLLM("PumasiCancelSelectDecision")
    monkeypatch.setattr(pm, "model", SimpleNamespace(with_structured_output=lambda schema: s.apply_decision))
    monkeypatch.setattr(pm, "pumasi_cancel_select_model", s.cancel_select)
    s.gpt_calls = lambda: s.request_info.calls + s.list_filter.calls + s.apply_decision.calls + s.cancel_select.calls
    # 실행 환경의 USE_MOCK 과 상관없이 모의 데이터로 돌린다 (목록·지원 확정·취소가 실제 백엔드를 부르지 않게) [AI 추가] 261012
    # settings 는 한 객체를 함께 쓰므로 pumasi 노드와 pumasi_service 모두 모의 경로를 탄다.
    monkeypatch.setattr(pm.settings, "use_mock", True)
    # 지원 확정이 모의 목록을 바꾸지 않도록 복사본을 쓰고, 내 확정 일정은 테스트가 정한다
    monkeypatch.setattr(pm, "MOCK_PUMASI_HELP_REQUEST_LIST", copy.deepcopy(pm.MOCK_PUMASI_HELP_REQUEST_LIST))
    monkeypatch.setattr(pm, "MOCK_PUMASI_HELP_APPLICATION", copy.deepcopy(pm.MOCK_PUMASI_HELP_APPLICATION))
    s.schedule = []
    monkeypatch.setattr(pm, "fetch_my_confirmed_pumasi_schedule", lambda member_id: s.schedule)

    def say(text, member=MEMBER, **jev_answers):
        s.jev.answers = jev_answers
        s.jev.calls.clear()
        return graph.app.invoke(
            {"input_mode": "TEXT", "user_message": text, "member_id": member, "session_token": "token", "response": ""},
            config={"configurable": {"thread_id": s.thread}},
        )
    s.say = say
    return s


# A. 모집 시작
@pytest.mark.parametrize("text", ["품앗이 사람 모집해줘", "일손 좀 구해야겠어", "품앗이 요청 하나 등록할래"])
def test_request_start_without_slot_no_gpt(kiosk, text):
    out = kiosk.say(text, route="PUMASI_REQUEST")
    assert kiosk.request_info.calls == 0
    assert out["action"] == "PUMASI_REQUEST_COLLECTING"
    assert out["response"] == "어떤 일을 도와줄 사람을 모집하시나요?"  # [AI 수정] 261113 질문 순서: 할 일 -> 날짜 -> 시간 -> 장소 -> 인원 -> 준비물
    assert out["pumasi_missing_fields"][0] == "task"


def test_request_start_then_vague_answer_uses_gpt(kiosk):  # Python 으로 정해지지 않는 답만 Jev(답의 성격) -> GPT
    start_request(kiosk)  # [AI 수정] 261113 할 일을 먼저 묻는다
    kiosk.request_info.results = [pm.PumasiRequestInfo(work_date="2099-10-20")]
    out = kiosk.say("모레쯤 아무 때나", slot_answer="VALUE")
    assert kiosk.request_info.calls == 1
    assert kiosk.jev.calls == ["slot_answer"]  # 모으는 중에는 품앗이 의도 분류(route)를 다시 하지 않는다
    assert out["pumasi_request_state"]["work_date"] == "2099-10-20"
    assert out["response"] == "품앗이는 몇 시부터 몇 시까지 하실 건가요?"  # [AI 수정] 261111 오전·오후 -> 시각


@pytest.mark.parametrize("text", [
    "고추 따는 사람 구해줘", "밭일 좀 도와줘", "내일 사람 구해줘", "사람 3명 구해줘",
    "10월 20일 오전에 마을회관 앞에서 화단 물주기 도와줄 사람 모집해줘",
])
def test_request_start_with_slot_uses_gpt(kiosk, text):
    kiosk.request_info.results = [pm.PumasiRequestInfo()]
    kiosk.say(text, route="PUMASI_REQUEST")
    assert kiosk.request_info.calls == 1


def test_request_nonmember_no_gpt(kiosk):
    out = kiosk.say("품앗이 사람 모집해줘", member=None, route="PUMASI_REQUEST")
    assert kiosk.request_info.calls == 0
    assert out["action"] == "PUMASI_REQUEST_MEMBER_ONLY"


def start_request(kiosk):  # "품앗이 사람 모집해줘" -> 할 일 답 -> 날짜를 묻는 단계 [AI 수정] 261113 할 일을 먼저 묻는다
    out = kiosk.say("품앗이 사람 모집해줘", route="PUMASI_REQUEST")
    assert out["response"] == "어떤 일을 도와줄 사람을 모집하시나요?"
    kiosk.request_info.results = [pm.PumasiRequestInfo(task="화단 물주기")]  # 할 일은 자유로운 말이라 GPT
    out = kiosk.say("화단 물주기", slot_answer="VALUE")
    assert out["pumasi_request_state"]["task"] == "화단 물주기"
    assert out["response"] == "품앗이는 언제 진행하실 건가요?"
    kiosk.request_info.calls = 0  # 여기부터 센다 (뒤의 테스트는 날짜 단계부터의 GPT 호출만 본다)
    return out


def said(period, hour, minute=0):  # GPT 가 나눈 말한 시각 [AI 추가] 261111
    return pm.DecideTime(period=period, hour=hour, minute=minute)


def answer_time(kiosk):  # 시간 단계: 「오전 10시부터 12시까지」는 틀에 맞는 답이라 규칙(take_time_answer)으로 [AI 수정] 261112
    return kiosk.say("오전 10시부터 12시까지")


# B. 묻는 항목의 명백한 값은 Python 으로
def test_request_slots_python_first(kiosk):
    start_request(kiosk)

    out = kiosk.say("모레 해줘")
    assert kiosk.request_info.calls == 0 and kiosk.jev.calls == []
    assert out["response"] == "품앗이는 몇 시부터 몇 시까지 하실 건가요?"

    out = answer_time(kiosk)  # [AI 수정] 261112 틀에 맞는 시각은 규칙
    assert kiosk.request_info.calls == 0 and kiosk.jev.calls == []
    assert out["pumasi_request_state"]["start_time"] == "10:00" and out["pumasi_request_state"]["end_time"] == "12:00"
    assert out["pumasi_request_state"]["time_slot"]["code"] == "MORNING"  # 서버용으로 계산
    assert out["response"] == "품앗이를 어디에서 진행하실 건가요?"

    kiosk.request_info.results = [pm.PumasiRequestInfo(place="마을회관")]  # 장소는 자유로운 말이라 GPT
    out = kiosk.say("마을회관", slot_answer="VALUE")
    assert kiosk.request_info.calls == 1
    assert out["response"] == "몇 명을 모집하시나요?"  # [AI 수정] 261113 장소 -> 인원 -> 준비물

    out = kiosk.say("두 명이요")
    assert kiosk.jev.calls == [] and kiosk.request_info.calls == 1
    assert out["pumasi_request_state"]["headcount"] == 2
    assert out["response"] == "필요한 도구나 준비물이 있나요? 없으면 '없음'이라고 말씀해 주세요."

    out = kiosk.say("필요 없어")  # 준비물 없음: 그만두기(STOP)가 아니다. 마지막 항목: 지원 마감은 묻지 않고 바로 확인 안내 [AI 수정] 261030
    assert kiosk.jev.calls == [] and kiosk.request_info.calls == 1
    assert out["pumasi_request_state"]["equipment"] == "없음"
    assert out["action"] == "pumasi_request_confirm"
    assert out["response"] == pm.PUMASI_REQUEST_CONFIRM_GUIDE
    assert "apply_deadline_at" not in out["pumasi_request_state"]


def test_request_past_date_is_asked_again(kiosk):
    start_request(kiosk)
    out = kiosk.say("어제 도와줘")  # [AI 수정] 261111
    assert kiosk.request_info.calls == 0 and kiosk.jev.calls == []
    yesterday = korean_day((pm.now_kst().date() - timedelta(days=1)).isoformat())
    assert out["response"] == (
        f"{yesterday}은 이미 지난 날짜예요. 날짜는 내일부터 고를 수 있어요.\n품앗이는 언제 진행하실 건가요?"  # [AI 수정] 261104
    )
    assert "work_date" not in out["pumasi_request_state"]


def test_request_invalid_calendar_date(kiosk):
    start_request(kiosk)
    out = kiosk.say("2월 30일에 부탁해")
    assert kiosk.request_info.calls == 0
    assert out["response"] == "2월 30일은 없는 날짜예요. 날짜는 내일부터 고를 수 있어요.\n품앗이는 언제 진행하실 건가요?"  # [AI 수정] 261104


def test_request_calendar_date_not_guessed(kiosk):  # 달력이 있어야 아는 날은 GPT 가 비워 두고 날짜로 다시 묻는다
    start_request(kiosk)
    kiosk.request_info.results = [pm.PumasiRequestInfo()]
    out = kiosk.say("이번 추석 전날에 부탁해", slot_answer="VALUE")
    assert kiosk.request_info.calls == 1
    assert out["response"] == "몇 월 며칠인지 날짜로 말씀해 주세요.\n품앗이는 언제 진행하실 건가요?"


# B-2. 「7일」처럼 일만 말한 날짜 [AI 추가] 261104
def fix_today(monkeypatch, month, day):
    monkeypatch.setattr(pm, "now_kst", lambda: datetime(2026, month, day, 10, 0))
    monkeypatch.setattr(korean_dates, "now_kst", lambda: datetime(2026, month, day, 10, 0))  # [AI 추가] 261111 날짜 계산은 korean_dates


@pytest.mark.parametrize("today, expected", [
    ((11, 4), "2026-11-07"),   # 다가오는 7일
    ((11, 10), "2026-12-07"),  # 이번 달 7일이 지났으면 다음 달
    ((12, 10), "2027-01-07"),  # 12월에 지났으면 내년 1월
])
def test_request_day_only_date(kiosk, monkeypatch, today, expected):
    fix_today(monkeypatch, *today)
    start_request(kiosk)
    out = kiosk.say("7일이요")
    assert kiosk.request_info.calls == 0 and kiosk.jev.calls == []
    assert out["pumasi_request_state"]["work_date"] == expected


def test_request_day_only_today_is_not_moved_to_next_month(kiosk, monkeypatch):  # 오늘이 7일이면 오늘로 받고 안내
    fix_today(monkeypatch, 11, 7)
    start_request(kiosk)
    out = kiosk.say("7일")
    assert kiosk.request_info.calls == 0
    assert "work_date" not in out["pumasi_request_state"]
    assert out["response"] == "오늘은 모집할 수 없어요. 날짜는 내일부터 고를 수 있어요.\n품앗이는 언제 진행하실 건가요?"


def test_request_day_only_missing_day_is_not_moved_to_next_month(kiosk, monkeypatch):  # 11월에 31일
    fix_today(monkeypatch, 11, 4)
    start_request(kiosk)
    out = kiosk.say("31일에 해줘")
    assert kiosk.request_info.calls == 0
    assert "work_date" not in out["pumasi_request_state"]
    assert out["response"] == "11월 31일은 없는 날짜예요. 날짜는 내일부터 고를 수 있어요.\n품앗이는 언제 진행하실 건가요?"  # [AI 추가] 261104


def test_request_day_only_with_other_slots_uses_rule_not_gpt_date(kiosk, monkeypatch):  # GPT 로 뽑아도 날짜는 규칙대로
    fix_today(monkeypatch, 11, 4)
    kiosk.request_info.results = [pm.PumasiRequestInfo(work_date="2026-12-07", place="마을회관", task="제초")]
    out = kiosk.say("7일 마을회관 제초 사람 구해줘", route="PUMASI_REQUEST")
    assert kiosk.request_info.calls == 1
    assert out["pumasi_request_state"]["work_date"] == "2026-11-07"
    assert out["pumasi_request_state"]["place"] == "마을회관"


def test_request_day_only_missing_day_with_other_slots(kiosk, monkeypatch):
    fix_today(monkeypatch, 11, 4)
    kiosk.request_info.results = [pm.PumasiRequestInfo(work_date="2026-12-31", place="마을회관")]
    out = kiosk.say("31일 마을회관에서 사람 구해줘", route="PUMASI_REQUEST")
    assert "work_date" not in out["pumasi_request_state"]
    assert out["pumasi_request_state"]["place"] == "마을회관"
    assert out["response"].startswith("11월 31일은 없는 날짜예요. 날짜는 내일부터 고를 수 있어요.\n")


@pytest.mark.parametrize("text", ["17일까지 받을게", "2일 동안 해줘", "3일간", "3일 뒤에", "11월 7일", "모레", "다음주 수요일"])  # [AI 추가] 261104
def test_day_only_rule_does_not_catch_other_dates(monkeypatch, text):  # 마감일·기간·상대 날짜·다른 날짜 표현은 규칙으로 다시 정하지 않는다
    fix_today(monkeypatch, 11, 4)
    assert pm.take_rule_date(text) is None


# B-3. 날짜와 요일을 같이 말하면 요일이 달라도 날짜 기준 (요일이 다른지는 02 확인 단계가 미리 묻는다) [AI 추가] 261104
@pytest.mark.parametrize("text", ["7일 토요일이요", "7일 수요일", "11월 7일 수요일에 해줘", "수요일 11월 7일"])
def test_request_date_with_weekday_uses_date(kiosk, monkeypatch, text):
    fix_today(monkeypatch, 11, 4)
    start_request(kiosk)
    out = kiosk.say(text)
    assert kiosk.request_info.calls == 0 and kiosk.jev.calls == []
    assert out["pumasi_request_state"]["work_date"] == "2026-11-07"


def test_request_date_with_weekday_and_other_slots_uses_date_not_gpt(kiosk, monkeypatch):  # 02 에서 「응」 한 뒤 /ai/chat 으로 온 말 [AI 추가] 261104
    fix_today(monkeypatch, 11, 4)
    kiosk.request_info.results = [pm.PumasiRequestInfo(work_date="2026-11-11", place="마을회관", task="제초")]  # GPT 가 수요일(11일)을 골라도
    out = kiosk.say("7일 수요일 마을회관 제초 사람 구해줘", route="PUMASI_REQUEST")
    assert out["pumasi_request_state"]["work_date"] == "2026-11-07"


# [AI 추가] 261104
@pytest.mark.parametrize("text, expected", [
    ("7일 수요일", {"confirm_text": "11월 7일은 토요일이에요. 맞나요?",
                   "date_check": {"date": "2026-11-07", "said_weekday": "수요일", "weekday": "토요일"}}),
    ("11월 7일 수요일 마을회관 제초", {"confirm_text": "11월 7일은 토요일이에요. 맞나요?",
                                   "date_check": {"date": "2026-11-07", "said_weekday": "수요일", "weekday": "토요일"}}),
    ("7일 토요일", None),  # 요일이 맞으면 물을 것 없음
    ("7일 마을회관 제초", None),
    ("31일", {"confirm_text": "11월 31일은 없는 날짜예요. 날짜는 내일부터 고를 수 있어요.", "date_invalid": True}),
    ("4일", {"confirm_text": "오늘은 모집할 수 없어요. 날짜는 내일부터 고를 수 있어요.", "date_invalid": True}),
    ("10월 7일 수요일", {"confirm_text": "10월 7일은 이미 지난 날짜예요. 날짜는 내일부터 고를 수 있어요.", "date_invalid": True}),
    ("마을회관 제초", None),
])
def test_request_date_check_for_confirm_step(monkeypatch, text, expected):  # /api/ai/keywords 가 02 확인 단계에 주는 값 [AI 추가] 261104
    fix_today(monkeypatch, 11, 4)
    assert pm.request_date_check(text) == expected


def test_day_only_rule_is_not_used_for_list_filter():  # 목록 고르기는 예전대로 「7일」을 날짜로 보지 않는다
    assert pm.take_request_date(pm.answer_text("7일")) is None


# C. 답의 성격 (Jev): DEFER / STOP / OTHER 는 GPT 없이
def test_request_place_deferred_is_undecided(kiosk):
    start_request(kiosk)
    kiosk.say("모레 해줘")
    answer_time(kiosk)  # [AI 수정] 261111
    out = kiosk.say("주소는 나중에 알려줄게", slot_answer="DEFER")
    assert kiosk.request_info.calls == 0 and kiosk.jev.calls == ["slot_answer"]
    assert out["pumasi_request_state"]["place"] == "미정"
    assert out["response"] == "장소는 '미정'으로 둘게요.\n몇 명을 모집하시나요?"  # [AI 수정] 261113 장소 다음은 인원


def test_request_date_cannot_be_deferred(kiosk):
    start_request(kiosk)
    out = kiosk.say("날짜는 나중에 정할게", slot_answer="DEFER")
    assert kiosk.request_info.calls == 0
    assert out["response"] == "모집 글을 올리려면 날짜가 지금 필요해요.\n품앗이는 언제 진행하실 건가요?"


def test_request_stop_while_collecting(kiosk):
    start_request(kiosk)
    out = kiosk.say("아 됐다 필요없겠다", slot_answer="STOP")
    assert kiosk.request_info.calls == 0
    assert out["action"] == "PUMASI_REQUEST_STOPPED" and out["pumasi_request_state"] is None


# D. 필수값이 남았는데 확인하는 말만 함
def test_confirm_words_with_missing_field_asks_again(kiosk):
    kiosk.request_info.results = [pm.PumasiRequestInfo(
        start_time=said("오전", 10), end_time=said(None, 12), place="마을회관", task="청소", equipment="빗자루",  # [AI 수정] 261111
        headcount=2,
    )]
    out = kiosk.say("오전 10시부터 12시까지 마을회관 청소할 사람 2명 모집해줘. 준비물은 빗자루고 10월 18일까지 받을게", route="PUMASI_REQUEST")
    assert out["response"] == "품앗이는 언제 진행하실 건가요?"

    out = kiosk.say("그대로 등록해", slot_answer="OTHER", route="PUMASI_REQUEST")
    assert kiosk.request_info.calls == 1  # 첫 턴의 추출 1회뿐
    assert kiosk.jev.calls == ["slot_answer", "route"]  # 다른 품앗이 기능 요청인지 한 번 더 본다 (모집이면 그대로)
    assert out["action"] == "PUMASI_REQUEST_COLLECTING"
    assert out["response"] == "품앗이는 언제 진행하실 건가요?"


# D-2. 물은 항목과 다른 항목을 답함: 물은 항목은 참고용이고, 답에 든 값은 모두 받는다 [AI 추가] 261016
@pytest.mark.parametrize("disposition", ["VALUE", "OTHER"])  # Jev 가 OTHER 로 보더라도 버리지 않는다
def test_other_field_answer_is_kept(kiosk, disposition):
    start_request(kiosk)  # 날짜를 묻는 중에 장소를 답한다 [AI 수정] 261113 할 일은 먼저 물으므로 장소로
    kiosk.request_info.results = [pm.PumasiRequestInfo(place="마을회관 앞")]
    out = kiosk.say("마을회관 앞에서 할 거야", slot_answer=disposition, route="PUMASI_REQUEST")
    assert kiosk.request_info.calls == 1
    assert out["pumasi_request_state"]["place"] == "마을회관 앞"
    assert out["response"] == "품앗이는 언제 진행하실 건가요?"  # 날짜는 여전히 비어 있어 다시 묻는다
    assert not out.get("pumasi_request_notice")  # "날짜로 말씀해 주세요" 같은 잘못된 안내 없이


@pytest.mark.parametrize("text,no_value", [
    ("그대로 등록해", True), ("응", True), ("알아서 해줘", True), ("빨리 올려줘", True), ("뭐라고?", True),
    ("콩 수확할거야", False), ("마을회관 앞에서 할 거야", False), ("네 명", False), ("해변에서", False),
])
def test_request_no_value_words(text, no_value):  # OTHER 일 때 GPT 를 건너뛰는 말 [AI 추가] 261016
    assert pm.is_request_no_value(text) is no_value


@pytest.mark.parametrize("text", ["10월 20일 하우스에서", "10월 20일 와룡리 밭에서 해줘", "모레 해변 쪽에서 해"])
def test_date_with_place_is_not_fast_path(kiosk, text):  # 장소가 맺음말로 읽혀 버려지던 문제
    assert pm.parse_request_answer(text, "work_date") is None


@pytest.mark.parametrize("text", ["모레 해줘", "10월 20일이요", "10월 20일에 할 거예요", "모레 부탁드려요", "모레 와줘"])
def test_date_with_plain_ending_is_fast_path(kiosk, text):
    assert pm.parse_request_answer(text, "work_date") is not None


# B-2. 모집 시간: 틀에 맞는 답은 규칙, 나머지는 GPT 가 나누고(DecideTime) convert_to_24hour 가 "HH:MM" 으로 계산 (FE 261111 요청) [AI 수정] 261112
@pytest.mark.parametrize("start, end, expected, slot", [
    (said("오전", 10), said("오전", 11), ("10:00", "11:00"), "MORNING"),  # 11/11 서버 로그: 7시~12시로 바뀌던 말
    (said("오후", 2), said(None, 5), ("14:00", "17:00"), "AFTERNOON"),  # 끝에 오후가 없으면 시작보다 늦은 쪽
    (said("저녁", 7), said(None, 10), ("19:00", "22:00"), "AFTERNOON"),
    (said("밤", 10), said("새벽", 2), ("22:00", "02:00"), "AFTERNOON"),  # 다음 날로 넘김
    (said("오전", 10), said(None, 1), ("10:00", "13:00"), "ALL_DAY"),
    (said("낮", 12), said(None, 3), ("12:00", "15:00"), "AFTERNOON"),
    (said(None, 14), said(None, 17), ("14:00", "17:00"), "AFTERNOON"),  # 「14시」
    (said(None, 0), said(None, 4), ("00:00", "04:00"), "MORNING"),  # 0시는 애매하지 않다 [AI 추가] 261113
])
def test_request_time_range(start, end, expected, slot):  # [AI 수정] 261113 decide_time -> time_values (/ai/chat 과 같은 계산)
    values, notice = pm.time_values(start.model_dump(), end.model_dump())
    assert notice is None and "time_pending" not in values
    assert (values["start_time"], values["end_time"]) == expected
    request, _ = pm.check_request_values(values)
    assert request["time_slot"]["code"] == slot


# [AI 추가] 261113 FE 회신 261113: 시작 시각에 시간대가 없고 1~12시면 짐작하지 않고 오전·오후를 묻는다
@pytest.mark.parametrize("start, end", [
    (said(None, 9, 30), said(None, 12)),
    (said(None, 2), said(None, 5)),  # 예전에는 1~6시를 오후로 짐작했다
    (said(None, 7), None),
    (said(None, 12), said(None, 3)),
])
def test_request_time_without_period_is_pending(start, end):
    values, notice = pm.time_values(start.model_dump(), end.model_dump() if end else None)
    assert notice is None and "start_time" not in values and "end_time" not in values
    assert values["time_pending"] == {"start": start.model_dump(), "end": end.model_dump() if end else None}


def test_end_only_without_start_is_pending():  # 시작을 모르는 채 끝 시각만 「5시까지」
    values, _ = pm.time_values(None, said(None, 5).model_dump())
    assert values == {"time_pending": {"end": said(None, 5).model_dump()}}


@pytest.mark.parametrize("hour, question, retry", [
    (10, "오전 10시인가요, 오후 10시인가요?", "오전이면 '오전', 오후면 '오후'라고 말씀해 주세요."),
    (12, "낮 12시인가요, 밤 12시인가요?", "낮이면 '낮', 밤이면 '밤'이라고 말씀해 주세요."),
])
def test_period_question_words(hour, question, retry):
    assert pm.period_question({"hour": hour, "minute": 0}) == question
    assert pm.period_retry_notice({"hour": hour}) == retry
    assert pm.period_question({"hour": 9, "minute": 30}) == "오전 9시 30분인가요, 오후 9시 30분인가요?"


def to_time_step(kiosk):  # 할 일·날짜까지 답하고 시간을 묻는 단계
    start_request(kiosk)
    out = kiosk.say("모레 해줘")
    assert out["response"] == "품앗이는 몇 시부터 몇 시까지 하실 건가요?"


# FE 회신의 예시 표 그대로
@pytest.mark.parametrize("text, question, answer, expected", [
    ("오후 2시부터 5시까지", None, None, ("14:00", "17:00")),
    ("10시부터 11시까지", "오전 10시인가요, 오후 10시인가요?", "오전", ("10:00", "11:00")),
    ("2시부터 6시까지", "오전 2시인가요, 오후 2시인가요?", "새벽", ("02:00", "06:00")),
    ("12시부터 3시까지", "낮 12시인가요, 밤 12시인가요?", "낮", ("12:00", "15:00")),
    ("14시부터 17시까지", None, None, ("14:00", "17:00")),
    ("밤 11시부터 4시까지", None, None, ("23:00", "04:00")),
    ("7시부터 9시까지", "오전 7시인가요, 오후 7시인가요?", "저녁이요", ("19:00", "21:00")),
    ("10시부터 12시까지", "오전 10시인가요, 오후 10시인가요?", "오전으로 해줘", ("10:00", "12:00")),
])
def test_period_asked_by_rule(kiosk, text, question, answer, expected):
    to_time_step(kiosk)
    out = kiosk.say(text)
    if question:
        assert out["response"] == question
        assert "start_time" not in out["pumasi_request_state"] and "end_time" not in out["pumasi_request_state"]
        out = kiosk.say(answer)
    state = out["pumasi_request_state"]
    assert (state["start_time"], state["end_time"]) == expected
    assert "time_pending" not in state
    assert out["response"] == "품앗이를 어디에서 진행하실 건가요?"
    assert kiosk.request_info.calls == 0 and kiosk.jev.calls == []  # 묻고 답하는 동안 GPT·Jev 없이


def test_period_answer_not_understood_asks_again(kiosk):
    to_time_step(kiosk)
    kiosk.say("10시부터")
    out = kiosk.say("글쎄", slot_answer="VALUE")
    assert kiosk.request_info.calls == 0  # 시각을 다시 말한 게 아니면 GPT 없이
    assert out["response"] == "오전이면 '오전', 오후면 '오후'라고 말씀해 주세요.\n오전 10시인가요, 오후 10시인가요?"
    out = kiosk.say("오전 말고", slot_answer="VALUE")  # 부정이 섞이면 다시
    assert out["response"].startswith("오전이면 '오전'")
    out = kiosk.say("오후")
    assert out["pumasi_request_state"]["start_time"] == "22:00"
    assert out["response"] == "몇 시까지 하실 건가요?"  # 끝은 아직 말하지 않았다


def test_period_answer_with_clock_resays_time(kiosk):  # 「저녁 7시」처럼 시간대를 붙여 다시 말함
    to_time_step(kiosk)
    kiosk.say("7시부터")
    out = kiosk.say("저녁 7시요")
    assert out["pumasi_request_state"]["start_time"] == "19:00"
    assert kiosk.request_info.calls == 0


def test_period_stop_while_asking(kiosk):
    to_time_step(kiosk)
    kiosk.say("10시부터")
    out = kiosk.say("아 됐다 그만할래", slot_answer="STOP")
    assert out["action"] == "PUMASI_REQUEST_STOPPED"


def test_inferred_end_crossing_day_asks_end_again(kiosk):  # FE 회신 §3: 오후 2시부터 1시 -> 다음 날 1시는 맞지 않는 시간
    to_time_step(kiosk)
    out = kiosk.say("오후 2시부터 1시까지")
    assert out["pumasi_request_state"]["start_time"] == "14:00" and "end_time" not in out["pumasi_request_state"]
    assert out["response"] == "끝나는 시간을 다시 확인할게요. 오전·오후도 같이 말씀해 주세요.\n몇 시까지 하실 건가요?"
    out = kiosk.say("오후 6시")
    assert out["pumasi_request_state"]["end_time"] == "18:00"


def test_period_asked_when_modifying_time(kiosk):  # 최종 확인에서 「9시부터로 바꿔줘」: 다른 항목이 다 있어도 오전·오후를 먼저 묻는다
    kiosk.request_info.results = [pm.PumasiRequestInfo(**FULL_REQUEST)]
    kiosk.say("10월 20일 오전 10시부터 12시까지 마을회관 앞 화단 물주기 3명 모집해줘. 준비물 없음", route="PUMASI_REQUEST")
    kiosk.request_info.results = [pm.PumasiRequestInfo(start_time=said(None, 9))]
    out = kiosk.say("시간을 9시부터로 바꿔줘", request_confirm="modify")
    assert out["action"] == "PUMASI_REQUEST_COLLECTING"
    assert out["response"] == "오전 9시인가요, 오후 9시인가요?"
    assert out["pumasi_request_state"]["start_time"] == "10:00"  # 답하기 전에는 그대로
    out = kiosk.say("아침")
    assert out["action"] == "pumasi_request_confirm"
    assert out["pumasi_request_state"]["start_time"] == "09:00" and out["pumasi_request_state"]["end_time"] == "12:00"


def test_keyword_chip_still_guesses():  # 키워드 확인 창의 시간 칩은 지금처럼 짐작한 값 (화면에서 보고 고친다)
    from app.ai.services.korean_time import CLOCK_RE, match_to_24hour
    assert match_to_24hour(CLOCK_RE.search("2시")) == "14:00"


def test_request_time_start_then_end(kiosk):  # 시작만 말함 -> 「몇 시까지 하실 건가요?」 -> 끝 시각은 시작보다 늦은 쪽
    start_request(kiosk)
    kiosk.say("모레 해줘")
    out = kiosk.say("오후 2시부터")
    assert out["pumasi_request_state"]["start_time"] == "14:00"
    assert out["response"] == "몇 시까지 하실 건가요?"
    out = kiosk.say("5시")  # 끝을 묻는 중이라 끝 시각
    assert out["pumasi_request_state"]["end_time"] == "17:00"
    assert out["pumasi_request_state"]["time_slot"]["code"] == "AFTERNOON"
    assert kiosk.request_info.calls == 0 and kiosk.jev.calls == []


# 틀에 맞는 답만 규칙으로 [AI 추가] 261112
@pytest.mark.parametrize("text, field, current, expected", [
    ("오전 10시부터 오전 11시까지", "start_time", None, {"start_time": "10:00", "end_time": "11:00"}),
    ("오후 2시부터 5시까지로 해줘", "start_time", None, {"start_time": "14:00", "end_time": "17:00"}),
    ("열 시쯤", "start_time", None, {"time_pending": {"start": {"period": None, "hour": 10, "minute": 0}, "end": None}}),  # 「쯤」은 그 시각. [AI 수정] 261113 시간대가 없으니 묻는다
    ("열한 시 반부터", "start_time", None, {"time_pending": {"start": {"period": None, "hour": 11, "minute": 30}, "end": None}}),
    ("저녁 일곱 시부터", "start_time", None, {"start_time": "19:00"}),  # [AI 추가] 261113
    ("5시까지", "end_time", {"start_time": "14:00"}, {"end_time": "17:00"}),
    ("밤 10시부터 새벽 2시까지", "start_time", None, {"start_time": "22:00", "end_time": "02:00"}),
])
def test_time_answer_by_rule(text, field, current, expected):
    assert pm.parse_request_answer(text, field, current) == (expected, None)


@pytest.mark.parametrize("text", [
    "점심 먹고",                    # 시(숫자)가 없으면 시각을 만들지 않는다
    "오전에",
    "10시 말고 11시",               # 부정
    "18일 오후 6시까지 받을게",      # 지원 마감
    "한 시간 정도면 돼",             # 걸리는 시간
    "점심 먹고 1시부터 4시까지 할게",  # 틀 밖의 말이 섞임 -> GPT
])
def test_time_answer_not_by_rule(text):
    assert pm.parse_request_answer(text, "start_time") is None


def test_request_time_outside_pattern_uses_gpt(kiosk):  # 틀 밖의 말: GPT 가 나누고 convert_to_24hour 가 계산
    start_request(kiosk)
    kiosk.say("모레 해줘")
    kiosk.request_info.results = [pm.PumasiRequestInfo(start_time=said(None, 1), end_time=said(None, 4))]
    out = kiosk.say("점심 먹고 1시부터 4시까지 할게", slot_answer="VALUE")
    assert kiosk.request_info.calls == 1
    assert out["response"] == "오전 1시인가요, 오후 1시인가요?"  # [AI 수정] 261113 GPT 경로도 시간대가 없으면 묻는다
    out = kiosk.say("오후")
    assert kiosk.request_info.calls == 1
    assert (out["pumasi_request_state"]["start_time"], out["pumasi_request_state"]["end_time"]) == ("13:00", "16:00")


def test_request_time_without_clock_is_asked_again(kiosk):  # 「오전에」처럼 시각 없이 말함: GPT 가 비워 두면 다시 묻는다
    start_request(kiosk)
    kiosk.say("모레 해줘")
    kiosk.request_info.results = [pm.PumasiRequestInfo()]
    out = kiosk.say("오전에", slot_answer="VALUE")
    assert "start_time" not in out["pumasi_request_state"]
    assert out["response"] == "몇 시인지 시각으로 말씀해 주세요.\n품앗이는 몇 시부터 몇 시까지 하실 건가요?"


def test_request_end_before_start_is_dropped():  # 아침 7시~6시처럼 잘못 맞춘 시간 (Front isValidRange)
    request, notice = pm.check_request_values({"start_time": "07:00", "end_time": "06:00"})
    assert request == {"start_time": "07:00"} and notice == "끝나는 시간이 시작 시간과 같거나 더 빨라요."


def test_draft_sends_start_and_end_time():  # FE 요청 ③: draft 의 start_time·end_time, E-03 단계 칸
    from app.api.ai import _pumasi_draft, _split_pumasi_slots
    draft = _pumasi_draft({"start_time": "10:00", "end_time": "11:00", "time_slot": {"code": "MORNING", "label": "오전"},
                           "task": "제초"})
    assert draft == {"start_time": "10:00", "end_time": "11:00", "time_slot": "MORNING", "task": "제초"}
    slots, later = _split_pumasi_slots(draft, "E-03")
    assert slots == {"start_time": "10:00", "end_time": "11:00", "time_slot": "MORNING"} and later == {"task": "제초"}


# E·F. 목록 검색: 목록에 있는 이름은 Python 으로, 내 지원 내역은 따로
def test_plain_list_has_no_my_applications(kiosk):
    out = kiosk.say("품앗이 뭐 있어?", route="PUMASI_LIST")
    assert kiosk.list_filter.calls == 0
    assert out["action"] == "PUMASI_HELP_REQUEST_LIST"
    assert "내 품앗이 지원 내역" not in out["response"]


def test_list_search_by_task_name_no_gpt(kiosk):
    out = kiosk.say("창고에 쌀 포대 옮기기 품앗이 보여줘", route="PUMASI_LIST")
    assert kiosk.list_filter.calls == 0
    assert [p["task"] for p in out["pumasi_last_list"]] == ["창고에 쌀 포대 옮기기"]
    assert out["response"].startswith("창고에 쌀 포대 옮기기 조건에 맞는 품앗이 목록이에요.")
    assert "내 품앗이 지원 내역" not in out["response"]


def test_list_search_by_date_and_time_slot_no_gpt(kiosk):
    out = kiosk.say("오후에 하는 품앗이 있어?", route="PUMASI_LIST")
    assert kiosk.list_filter.calls == 0
    assert out["pumasi_last_list"] and all(p["time_slot"]["code"] == "AFTERNOON" for p in out["pumasi_last_list"])


def test_my_applications_only(kiosk):
    out = kiosk.say("내가 지원한 내역 보여줘")
    assert kiosk.list_filter.calls == 0 and kiosk.jev.calls == []
    assert out["action"] == "PUMASI_MY_APPLICATION_LIST"
    assert out["response"].startswith("내 품앗이 지원 내역이에요.")
    assert "품앗이 목록이에요" not in out["response"]


# G. 직전 검색 결과에 대고 "나도 참여할게"
def test_apply_to_single_full_result_says_unavailable(kiosk):
    kiosk.say("창고에 쌀 포대 옮기기 품앗이 보여줘", route="PUMASI_LIST")
    out = kiosk.say("나도 참여할게")
    assert kiosk.jev.calls == []
    assert out["action"] == "PUMASI_APPLY_UNAVAILABLE"
    assert out["response"] == "창고에 쌀 포대 옮기기 품앗이는 현재 지원할 수 없습니다."


def test_apply_to_single_open_result_selects_it(kiosk):
    kiosk.say("고추 거 보여줘", route="PUMASI_LIST")
    out = kiosk.say("나도 참여할게")
    assert kiosk.jev.calls == []
    assert out["selected_pumasi"]["task"] == "고추밭 고추 따기"
    assert out["action"] in ("pumasi_apply_confirm", "pumasi_apply_conflict_confirm")


def test_apply_to_many_results_asks_which_then_number(kiosk):
    first = kiosk.say("마을회관 거 보여줘", route="PUMASI_LIST")
    shown = first["pumasi_last_list"]
    assert len(shown) > 1

    out = kiosk.say("나도 참여할게")
    assert out["action"] == "pumasi_apply_selection"  # [AI 수정] 261022 PUMASI_APPLY_LIST -> pumasi_apply_selection
    assert out["response"].startswith("방금 보여드린 품앗이 중 어느 것에 지원하시겠어요?")

    out = kiosk.say("2번")
    assert out["selected_pumasi"]["help_request_id"] == shown[1]["help_request_id"]


# H. 빈 검색 결과 뒤의 혼잣말은 새 모집으로 바로 가지 않는다
def test_comment_after_empty_result_asks_what_next(kiosk):
    kiosk.list_filter.results = [pm.PumasiListFilter(place="서울역", task="고추", date_from="2026-12-31", date_to="2026-12-31")]
    out = kiosk.say("12월 31일 밤에 서울역에서 하는 고추 따기 품앗이 있어?", route="PUMASI_LIST")
    assert out["pumasi_last_list"] == []

    out = kiosk.say("도와줄 수 있는 사람이 없네", empty_list_followup="COMMENT")
    assert kiosk.jev.calls == ["empty_list_followup"]  # 일반 의도 분류(route)는 부르지 않는다
    assert kiosk.request_info.calls == 0
    assert out["action"] == "PUMASI_HELP_REQUEST_LIST"
    assert out["response"] == "다른 조건으로 찾아볼까요, 아니면 새 품앗이를 모집할까요?"

    kiosk.request_info.results = [pm.PumasiRequestInfo()]
    out = kiosk.say("그럼 내가 모집할래", empty_list_followup="REQUEST")
    assert out["action"] == "PUMASI_REQUEST_COLLECTING"


def pumasi_item(task):
    return next(dict(p) for p in pm.fetch_pumasi_list() if p["task"] == task)


# I. 같은 시간대 충돌에서 "둘 다 갈게"
def test_conflict_both_is_not_keep(kiosk):
    kiosk.schedule = [{**pumasi_item("마을회관 화단 잡초 뽑기"), "application_id": "HA-OLD"}]
    out = kiosk.say("감자밭 감자 캐기 품앗이에 지원할래", route="PUMASI_APPLY")
    assert out["action"] == "pumasi_apply_conflict_confirm"

    out = kiosk.say("둘 다 갈게")
    assert kiosk.jev.calls == []  # 규칙으로
    assert out["action"] == "pumasi_apply_conflict_confirm"
    assert out["response"].startswith("두 품앗이가 같은 시간대라 모두 참여할 수 없어요.\n기존 품앗이와 새 품앗이 중 하나를 골라 주세요.")

    out = kiosk.say("글쎄 뭐가 좋을까", apply_conflict="unclear")  # 애매하면 Jev
    assert kiosk.jev.calls == ["apply_conflict"]
    assert out["action"] == "pumasi_apply_conflict_confirm"

    out = kiosk.say("1번")
    assert out["action"] == "PUMASI_APPLY_COMPLETED"
    assert out["response"] == "알겠습니다. 기존에 지원한 '마을회관 화단 잡초 뽑기' 품앗이를 그대로 유지할게요."


# M. 끝난 뒤 대상 없이 "다시 …"
def test_repeat_after_apply_completed_asks_which(kiosk):
    kiosk.say("고추밭 고추 따기 품앗이에 지원할래", route="PUMASI_APPLY")
    out = kiosk.say("응", apply_confirm="confirm")
    assert out["action"] == "PUMASI_APPLY_COMPLETED"

    out = kiosk.say("다시 수락할게")
    assert kiosk.jev.calls == []
    assert out["action"] == "PUMASI_APPLY_CLARIFY"
    assert out["response"] == "'고추밭 고추 따기' 품앗이 지원은 이미 완료됐어요.\n어떤 품앗이를 말씀하시는지 알려 주세요."


def test_repeat_with_target_after_completed_applies(kiosk):  # 대상을 말하면 평소처럼 지원
    kiosk.say("고추밭 고추 따기 품앗이에 지원할래", route="PUMASI_APPLY")
    kiosk.say("응", apply_confirm="confirm")
    out = kiosk.say("또 마을회관 대청소도 지원할래")
    assert out["selected_pumasi"]["task"] == "마을회관 대청소"


def test_repeat_list_after_completed_shows_list(kiosk):  # "다시 목록 보여줘" 는 되묻지 않는다
    kiosk.say("고추밭 고추 따기 품앗이에 지원할래", route="PUMASI_APPLY")
    kiosk.say("응", apply_confirm="confirm")
    out = kiosk.say("다시 목록 보여줘", route="PUMASI_LIST")
    assert out["action"] == "PUMASI_HELP_REQUEST_LIST"


# J. GPT 가 뽑은 날짜도 Python 으로 확인한다
FULL_REQUEST = dict(
    work_date="2099-10-20", start_time=said("오전", 10), end_time=said(None, 12), place="마을회관 앞", task="화단 물주기",  # [AI 수정] 261111 시각
    equipment="없음", headcount=3,
)


def test_gpt_invalid_calendar_date_not_saved(kiosk):
    kiosk.request_info.results = [pm.PumasiRequestInfo(**{**FULL_REQUEST, "work_date": "2099-02-30"})]
    out = kiosk.say("2월 30일 오전에 마을회관 앞 화단 물주기 3명 모집해줘", route="PUMASI_REQUEST")
    assert "work_date" not in out["pumasi_request_state"]
    assert out["response"] == "2월 30일은 없는 날짜예요. 날짜는 내일부터 고를 수 있어요.\n품앗이는 언제 진행하실 건가요?"  # [AI 수정] 261104


# 지원 마감을 말해도 받지 않고 묻지도 않는다: 초안·화면에 칸이 없고 백엔드가 작업일 전날 18:00 으로 정한다 [AI 추가] 261030
def test_deadline_not_asked_and_not_collected(kiosk, monkeypatch):
    created = []
    monkeypatch.setattr(pm, "create_pumasi_request", lambda request: created.append(dict(request)) or
                        {"success": True, "request": {"help_request_id": "HR-NEW"}})
    assert not hasattr(pm.PumasiRequestInfo(), "apply_deadline_at")

    kiosk.request_info.results = [pm.PumasiRequestInfo(**FULL_REQUEST)]
    out = kiosk.say("10월 20일 오전 마을회관 앞 화단 물주기 3명 모집해줘. 준비물 없고 18일 오후 6시까지 받을게", route="PUMASI_REQUEST")
    assert out["pumasi_missing_fields"] == []
    assert out["response"] == "모집 내용을 확인해 주세요. 잘못된 내용은 다시 고칠 수 있어요."

    out = kiosk.say("응 올려줘", request_confirm="confirm")
    assert out["action"] == "PUMASI_REQUEST_COMPLETED"
    assert "apply_deadline_at" not in created[0]


def test_create_request_sends_work_times_and_lets_backend_set_deadline(monkeypatch):
    from app.ai.services import pumasi_service as svc
    sent = {}

    class Response:
        status_code = 200
        ok = True
        def json(self):
            return {"help_request_id": "HR-NEW"}

    def fake_post(url, json, headers, timeout):
        sent.update(json)
        return Response()

    monkeypatch.setattr(svc.settings, "use_mock", False)
    monkeypatch.setattr(svc.requests, "post", fake_post)
    monkeypatch.setattr(svc, "auth_headers", lambda: {})
    monkeypatch.setattr(svc, "check_response", lambda response: None)
    request = {"work_date": "2099-10-20", "time_slot": {"code": "AFTERNOON", "label": "오후"}, "place": "마을회관 앞",
               "task": "화단 물주기", "equipment": "없음", "headcount": 3,
               "start_time": "14:00", "end_time": "15:00"}
    assert svc.create_pumasi_request(request)["success"] is True
    assert sent["start_time"] == "14:00"
    assert sent["end_time"] == "15:00"
    assert sent["headcount"] == 3 and "apply_deadline_at" not in sent


def test_confirm_reaches_screen_as_collected():  # 프론트가 초안을 합쳐 E-04 로 가는 이름으로 나간다 [AI 추가] 261030
    from app.api.ai import ACTION_NEXT_ACTION_MAP, ACTION_SCREEN_MAP, CLIENT_ACTION_ALIAS
    assert CLIENT_ACTION_ALIAS["pumasi_request_confirm"] == "PUMASI_REQUEST_COLLECTED"
    assert ACTION_NEXT_ACTION_MAP["pumasi_request_confirm"] == "confirm_draft"
    assert "pumasi_request_confirm" not in ACTION_SCREEN_MAP  # E-02 표로 빠지면 안 된다


# L. 최종 확인에서 고치기
def test_modify_at_confirm_updates_and_asks_again(kiosk, monkeypatch):
    created = []
    monkeypatch.setattr(pm, "create_pumasi_request", lambda request: created.append(dict(request)) or
                        {"success": True, "request": {"help_request_id": "HR-NEW"}})

    kiosk.request_info.results = [pm.PumasiRequestInfo(**FULL_REQUEST)]
    out = kiosk.say("10월 20일 오전 마을회관 앞 화단 물주기 3명 모집해줘. 준비물 없고 18일 오후 6시까지", route="PUMASI_REQUEST")
    assert out["action"] == "pumasi_request_confirm" and out["response"] == pm.PUMASI_REQUEST_CONFIRM_GUIDE  # [AI 수정] 261023 pumasi_confirm -> pumasi_request_confirm

    kiosk.request_info.results = [pm.PumasiRequestInfo(headcount=2, start_time=said("오후", 2), end_time=said(None, 5))]  # [AI 수정] 261111
    out = kiosk.say("세 명 말고 두 명으로, 오전 말고 오후 2시부터 5시까지로 해줘", request_confirm="modify")
    assert kiosk.request_info.calls == 2
    assert out["action"] == "pumasi_request_confirm"  # [AI 수정] 261023 pumasi_confirm -> pumasi_request_confirm
    assert out["response"] == f"말씀하신 대로 바꿨어요.\n{pm.PUMASI_REQUEST_CONFIRM_GUIDE}"
    assert out["pumasi_request_state"]["headcount"] == 2 and out["pumasi_request_state"]["start_time"] == "14:00"
    assert out["pumasi_request_state"]["time_slot"]["code"] == "AFTERNOON"
    assert out["pumasi_request_state"]["place"] == "마을회관 앞"  # 바꾸지 않은 값은 그대로

    kiosk.request_info.results = [pm.PumasiRequestInfo()]  # 새 값 없이 "장소를 바꿔줘"
    out = kiosk.say("장소를 바꿔줘", request_confirm="modify")
    assert out["action"] == "pumasi_request_confirm"  # [AI 수정] 261023 pumasi_confirm -> pumasi_request_confirm
    assert out["response"].startswith("무엇을 어떻게 바꿀지 말씀해 주세요.")

    out = kiosk.say("응 그렇게 해", request_confirm="confirm")
    assert out["action"] == "PUMASI_REQUEST_COMPLETED"
    assert created[0]["headcount"] == 2 and created[0]["time_slot"]["code"] == "AFTERNOON"


# 최종 확인에서 망설임("응 아니 잠깐"): 지우지도 GPT 를 부르지도 않고 요약을 다시 보여준다
def test_hold_at_confirm_shows_summary_again(kiosk):
    kiosk.request_info.results = [pm.PumasiRequestInfo(**FULL_REQUEST)]
    kiosk.say("10월 20일 오전 마을회관 앞 화단 물주기 3명 모집해줘. 준비물 없고 18일 오후 6시까지", route="PUMASI_REQUEST")

    out = kiosk.say("응 아니 잠깐", request_confirm="hold")
    assert kiosk.request_info.calls == 1  # 첫 턴의 추출뿐
    assert out["action"] == "pumasi_request_confirm"  # [AI 수정] 261023 pumasi_confirm -> pumasi_request_confirm
    assert out["pumasi_request_state"]["task"] == "화단 물주기"  # 모으던 내용 그대로
    assert out["response"] == (
        f"네, 천천히 확인해 보세요. 이대로 올릴지, 바꿀 곳이 있는지, 그만둘지 말씀해 주세요.\n{pm.PUMASI_REQUEST_CONFIRM_GUIDE}"
    )

    out = kiosk.say("응 올려줘", request_confirm="confirm")  # 이어서 정하면 평소처럼
    assert out["action"] in ("PUMASI_REQUEST_COMPLETED", "PUMASI_REQUEST_FAILED")


# 회귀(AI-T-006): 모집을 한 번 마친 뒤 같은 대화에서 다시 모집하면 pumasi_missing_fields 가 None 이라
# ", ".join(None) 으로 깨졌다 ("잠시 문제가 생겼어요"). [AI 추가] 261024
AI_T_006 = "10월 30일 오전에 마을회관 앞에서 쌀 포대 옮길 사람 2명 모집해줘."
AI_T_006_INFO = dict(work_date="2099-10-30", start_time=said("오전", 10), end_time=said(None, 12),  # [AI 수정] 261111
                     place="마을회관 앞", task="쌀 포대 옮기기", headcount=2)


def test_request_again_after_completed(kiosk, monkeypatch):
    monkeypatch.setattr(pm, "create_pumasi_request", lambda request: {"success": True, "request": {"help_request_id": "HR-NEW"}})
    kiosk.request_info.results = [pm.PumasiRequestInfo(**FULL_REQUEST)]
    kiosk.say("10월 20일 오전 마을회관 앞 화단 물주기 3명 모집해줘. 준비물 없고 18일 오후 6시까지", route="PUMASI_REQUEST")
    out = kiosk.say("응 올려줘", request_confirm="confirm")
    assert out["action"] == "PUMASI_REQUEST_COMPLETED"

    kiosk.request_info.results = [pm.PumasiRequestInfo(**AI_T_006_INFO)]
    out = kiosk.say(AI_T_006, route="PUMASI_REQUEST")
    assert out["action"] == "PUMASI_REQUEST_COLLECTING"
    assert out["pumasi_missing_fields"] == ["equipment"]
    assert out["response"].startswith("필요한 도구나 준비물이 있나요?")


# 회귀: 지원 취소 흐름 (번호로 고르고 확인) + 빈 검색 결과 뒤의 취소 요청
def cancel_fixture(kiosk, monkeypatch):
    item = {**pumasi_item("고추밭 고추 따기"), "status": {"code": "APPLIED", "label": "지원 완료"}, "work_date": "2099-10-20"}
    monkeypatch.setattr(pm, "fetch_my_pumasi_application_list", lambda member_id: {"success": True, "data": [item]})
    cancelled = []
    monkeypatch.setattr(pm, "cancel_existing_pumasi_application",
                        lambda state, help_request_id: cancelled.append(help_request_id) or {"success": True})
    return item, cancelled


def test_cancel_flow_still_works(kiosk, monkeypatch):
    item, cancelled = cancel_fixture(kiosk, monkeypatch)
    out = kiosk.say("품앗이 지원한 거 취소할래", route="PUMASI_CANCEL")
    assert out["action"] == "pumasi_cancel_selection"  # [백엔드 수정] 261019 PUMASI_CANCEL_LIST -> pumasi_cancel_selection
    out = kiosk.say("1번")
    assert out["action"] == "pumasi_cancel_confirm"
    out = kiosk.say("응", cancel_confirm="confirm")
    assert out["action"] == "PUMASI_CANCEL_COMPLETED" and cancelled == [item["help_request_id"]]
    assert kiosk.gpt_calls() == 0


def test_cancel_after_empty_search_goes_to_cancel(kiosk, monkeypatch):
    cancel_fixture(kiosk, monkeypatch)
    kiosk.list_filter.results = [pm.PumasiListFilter(place="서울역")]
    kiosk.say("서울역 근처 품앗이 있어?", route="PUMASI_LIST")
    out = kiosk.say("지원한 거 취소할래", empty_list_followup="CANCEL")
    assert out["action"] == "pumasi_cancel_selection"  # [백엔드 수정] 261019 PUMASI_CANCEL_LIST -> pumasi_cancel_selection


# O. 성능 목표: 아래 말은 품앗이 안에서 GPT 를 한 번도 부르지 않는다 (Jev 는 닫힌 선택에만)
def test_performance_targets_no_gpt(kiosk, monkeypatch):
    monkeypatch.setattr(pm, "create_pumasi_request", lambda request: {"success": True, "request": {"help_request_id": "HR-NEW"}})
    work_day = pm.now_kst().date() + timedelta(days=8)  # "10월 20일" 처럼 말하되 언제 돌려도 앞날이 되도록

    # [AI 수정] 261113 질문 순서: 할 일 -> 날짜 -> 시간 -> 장소 -> 인원 -> 준비물
    out = kiosk.say("품앗이 사람 모집해줘", route="PUMASI_REQUEST")
    assert out["response"] == "어떤 일을 도와줄 사람을 모집하시나요?"
    out = kiosk.say("그대로 등록해", slot_answer="OTHER", route="PUMASI_REQUEST")  # 할 일이 빠졌으니 같은 질문
    assert out["response"] == "어떤 일을 도와줄 사람을 모집하시나요?"
    assert kiosk.gpt_calls() == 0

    kiosk.request_info.results = [pm.PumasiRequestInfo(task="청소"), pm.PumasiRequestInfo(place="마을회관")]
    out = kiosk.say("청소", slot_answer="VALUE")  # 할 일·장소는 자유로운 말이라 GPT 가 맞다
    assert out["response"] == "품앗이는 언제 진행하실 건가요?"
    out = kiosk.say(f"{work_day.month}월 {work_day.day}일")
    assert out["response"] == "품앗이는 몇 시부터 몇 시까지 하실 건가요?"  # [AI 수정] 261111 오전·오후 -> 시각
    out = answer_time(kiosk)  # [AI 수정] 261112 틀에 맞는 시각은 규칙
    assert out["pumasi_request_state"]["start_time"] == "10:00" and out["pumasi_request_state"]["time_slot"]["code"] == "MORNING"
    assert kiosk.gpt_calls() == 1  # 할 일 1회뿐

    kiosk.say("마을회관", slot_answer="VALUE")
    assert kiosk.gpt_calls() == 2

    out = kiosk.say("2명")
    assert out["pumasi_request_state"]["headcount"] == 2
    out = kiosk.say("없어")
    assert out["pumasi_request_state"]["equipment"] == "없음"
    assert out["action"] == "pumasi_request_confirm"  # [AI 수정] 261023 pumasi_confirm -> pumasi_request_confirm
    out = kiosk.say("세 명으로 바꿔줘", request_confirm="modify")  # 고치기도 새 값이 명백하면 Python
    assert out["action"] == "pumasi_request_confirm" and out["pumasi_request_state"]["headcount"] == 3  # [AI 수정] 261023 pumasi_confirm -> pumasi_request_confirm
    out = kiosk.say("응", request_confirm="confirm")
    assert out["action"] == "PUMASI_REQUEST_COMPLETED"
    assert kiosk.gpt_calls() == 2  # 위의 장소·할 일 2회뿐

    out = kiosk.say("품앗이 지원할래", route="PUMASI_APPLY")
    assert out["action"] == "pumasi_apply_selection"  # [AI 수정] 261022 PUMASI_APPLY_LIST -> pumasi_apply_selection
    out = kiosk.say("첫 번째 거")
    assert out["action"] == "pumasi_apply_confirm"
    out = kiosk.say("응", apply_confirm="confirm")
    assert out["action"] == "PUMASI_APPLY_COMPLETED"

    out = kiosk.say("품앗이 뭐 있어?", route="PUMASI_LIST")
    assert out["action"] == "PUMASI_HELP_REQUEST_LIST"
    out = kiosk.say("내 지원 내역 보여줘")
    assert out["action"] == "PUMASI_MY_APPLICATION_LIST"
    assert kiosk.gpt_calls() == 2


# 결과 보고: 화면(내 품앗이 E-10)으로 보내기만 한다 [AI 추가] 261012
@pytest.mark.parametrize("text", ["품앗이 결과 보고할래", "결과 알려줄게", "누가 왔는지 알려줄게"])
def test_result_report_opens_screen(kiosk, text):
    out = kiosk.say(text, route="PUMASI_RESULT_REPORT")
    assert kiosk.jev.calls == ["route"] and kiosk.gpt_calls() == 0
    assert out["action"] == "PUMASI_RESULT_REPORT"
    assert out["response"] == "품앗이 결과보고 화면을 열어드릴게요."


def test_result_report_member_only(kiosk):
    out = kiosk.say("품앗이 결과 보고할래", member=None, route="PUMASI_RESULT_REPORT")
    assert kiosk.gpt_calls() == 0
    assert out["action"] == "PUMASI_RESULT_REPORT_MEMBER_ONLY"
    assert out["response"] == "품앗이 결과보고는 본인 확인을 하신 뒤에 할 수 있어요."


# 모집을 쓰던 중 결과 보고: 쓰던 모집은 지우지 않고 화면으로 간다, 나중에 이어서 할 수 있다
def test_result_report_while_collecting_keeps_draft(kiosk):
    start_request(kiosk)
    kiosk.say("모레 해줘")  # [AI 수정] 261111
    out = kiosk.say("결과 알려줄게", slot_answer="OTHER", route="PUMASI_RESULT_REPORT")
    assert kiosk.gpt_calls() == 0
    assert out["action"] == "PUMASI_RESULT_REPORT"
    assert out["response"] == "품앗이 결과보고 화면을 열어드릴게요. 작성하던 모집 내용은 그대로 남겨 둘게요."
    assert out["pumasi_request_state"]["work_date"]  # [AI 수정] 261111
    assert out["pumasi_request_state"]["task"] == "화단 물주기"  # [AI 추가] 261113 먼저 답한 할 일도 남는다

    out = kiosk.say("품앗이 사람 모집해줘", route="PUMASI_REQUEST")  # 이어서: 빠진 것부터 묻는다
    assert out["action"] == "PUMASI_REQUEST_COLLECTING"
    assert out["response"] == "품앗이는 몇 시부터 몇 시까지 하실 건가요?"


def test_result_report_while_confirming_keeps_draft(kiosk):
    kiosk.request_info.results = [pm.PumasiRequestInfo(**FULL_REQUEST)]
    kiosk.say("10월 20일 오전 마을회관 앞 화단 물주기 3명 모집해줘. 준비물 없고 18일 오후 6시까지", route="PUMASI_REQUEST")

    out = kiosk.say("결과 알려줄게", request_confirm="other", route="PUMASI_RESULT_REPORT")
    assert out["action"] == "PUMASI_RESULT_REPORT"  # 모집이 등록되지 않는다
    assert out["pumasi_request_state"]["task"] == "화단 물주기"


def test_other_at_confirm_that_is_about_recruiting_shows_summary(kiosk):
    kiosk.request_info.results = [pm.PumasiRequestInfo(**FULL_REQUEST)]
    kiosk.say("10월 20일 오전 마을회관 앞 화단 물주기 3명 모집해줘. 준비물 없고 18일 오후 6시까지", route="PUMASI_REQUEST")

    out = kiosk.say("모집은 어떻게 하는 거야", request_confirm="other", route="PUMASI_REQUEST")
    assert out["action"] == "pumasi_request_confirm"  # [AI 수정] 261023 pumasi_confirm -> pumasi_request_confirm
    assert out["response"].startswith("네, 천천히 확인해 보세요.")


def test_result_report_after_empty_search(kiosk):
    kiosk.list_filter.results = [pm.PumasiListFilter(place="서울역")]
    kiosk.say("서울역 근처 품앗이 있어?", route="PUMASI_LIST")
    out = kiosk.say("누가 왔는지 알려줄게", empty_list_followup="RESULT_REPORT")
    assert out["action"] == "PUMASI_RESULT_REPORT"


# 날짜로 지목: 그날 지원 가능한 품앗이가 하나면 바로 지원 확인, 여럿이면 목록 [AI 추가] 261012
# (모의 목록 날짜가 9월이라 연도 추정이 시간에 따라 바뀌지 않게 YYYY-MM-DD 로 말한다)
def test_apply_by_date_with_one_match_selects_it(kiosk):
    out = kiosk.say("2026-09-22 거 지원할래", route="PUMASI_APPLY")
    assert kiosk.gpt_calls() == 0
    assert out["selected_pumasi"]["task"] == "고추밭 고추 따기"
    assert out["action"] in ("pumasi_apply_confirm", "pumasi_apply_conflict_confirm")


def test_apply_by_date_with_many_matches_shows_list(kiosk):
    out = kiosk.say("2026-09-21 거 지원할래", route="PUMASI_APPLY")
    assert kiosk.gpt_calls() == 0
    assert out["action"] == "pumasi_apply_selection"  # [AI 수정] 261022 PUMASI_APPLY_LIST -> pumasi_apply_selection
    assert len(out["pumasi_help_request_list"]) == 2


def test_result_report_screen_mapping():
    from app.api.ai import ACTION_SCREEN_MAP
    assert ACTION_SCREEN_MAP["PUMASI_RESULT_REPORT"] == "E-10"


# [AI 추가] 261119 FE 확인 부탁 ① — 「지원하시겠어요?」 화면(E-08)에서 손으로 [신청하기]를 누른 뒤 「응」이 오면 다시 신청하지 않는다
class FakeResponse:
    def __init__(self, status_code, body):
        self.status_code, self.body = status_code, body

    def json(self):
        return self.body

    def raise_for_status(self):
        pass

# [AI 수정] 261120 already_applied 가 pumasi_service 로 옮겨져 그쪽 조회 함수도 바꾼다 (pumasi 노드 쪽 이름만 바꾸면 진짜 조회를 불렀다)
def fake_my_applications(monkeypatch, result):
    from app.ai.services import pumasi_service as svc
    monkeypatch.setattr(pm, "fetch_my_pumasi_application_list", lambda member_id: result)
    monkeypatch.setattr(svc, "fetch_my_pumasi_application_list", lambda member_id: result)

def reach_apply_confirm_on_backend(kiosk, monkeypatch, applied, post_response=(201, {})):
    out = kiosk.say("고추 거 보여줘", route="PUMASI_LIST")
    out = kiosk.say("나도 참여할게")
    assert out["action"] == "pumasi_apply_confirm"
    selected = out["selected_pumasi"]["help_request_id"]

    # 여기부터 실제 백엔드 경로 (지원 내역 조회·지원 요청은 가짜)
    monkeypatch.setattr(pm.settings, "use_mock", False)
    monkeypatch.setattr(pm, "auth_headers", lambda: {})
    items = [{"help_request_id": hid, "status": {"code": "APPLIED"}} for hid in applied(selected)]
    fake_my_applications(monkeypatch, {"success": True, "data": items})
    posts = []
    monkeypatch.setattr(pm.requests, "post", lambda url, **kw: posts.append(url) or FakeResponse(*post_response))
    return selected, posts

def test_yes_after_touch_apply_is_duplicate_without_posting(kiosk, monkeypatch):
    selected, posts = reach_apply_confirm_on_backend(kiosk, monkeypatch, applied=lambda hid: [hid])  # 손으로 이미 신청함
    out = kiosk.say("응", apply_confirm="confirm")
    assert out["action"] == "PUMASI_APPLY_DUPLICATE" and out["response"] == "이미 이 품앗이에 지원하셨어요."
    assert posts == []

def test_yes_without_earlier_apply_still_applies(kiosk, monkeypatch):
    selected, posts = reach_apply_confirm_on_backend(kiosk, monkeypatch, applied=lambda hid: ["HR-OTHER"])
    out = kiosk.say("응", apply_confirm="confirm")
    assert out["action"] == "PUMASI_APPLY_COMPLETED" and len(posts) == 1

def test_yes_when_history_unavailable_still_tries_apply(kiosk, monkeypatch):  # 지원 내역을 못 불러오면 막지 않는다
    selected, posts = reach_apply_confirm_on_backend(kiosk, monkeypatch, applied=lambda hid: [])
    fake_my_applications(monkeypatch, {"success": False, "user_sentences": ["x"]})
    out = kiosk.say("응", apply_confirm="confirm")
    assert out["action"] == "PUMASI_APPLY_COMPLETED" and len(posts) == 1

def test_backend_duplicate_409_for_same_request_is_duplicate(kiosk, monkeypatch):  # 확인과 요청 사이에 들어온 지원
    selected, posts = reach_apply_confirm_on_backend(kiosk, monkeypatch, applied=lambda hid: [])
    body = {"error_code": "SLOT_DUPLICATE_APPLICATION", "user_sentences": ["이미 지원한 품앗이예요."],
            "details": {"existing": {"help_request_id": selected}}}
    monkeypatch.setattr(pm.requests, "post", lambda url, **kw: posts.append(url) or FakeResponse(409, body))
    out = kiosk.say("응", apply_confirm="confirm")
    assert out["action"] == "PUMASI_APPLY_DUPLICATE" and len(posts) == 1

def test_backend_409_for_other_overlap_stays_failed(kiosk, monkeypatch):  # 다른 품앗이와 시간이 겹침은 그대로 실패 안내
    selected, posts = reach_apply_confirm_on_backend(kiosk, monkeypatch, applied=lambda hid: [])
    body = {"error_code": "SLOT_DUPLICATE_APPLICATION", "user_sentences": ["같은 시간에 이미 지원한 품앗이가 있어요."],
            "details": {"existing": {"help_request_id": "HR-OTHER"}}}
    monkeypatch.setattr(pm.requests, "post", lambda url, **kw: posts.append(url) or FakeResponse(409, body))
    out = kiosk.say("응", apply_confirm="confirm")
    assert out["action"] == "PUMASI_APPLY_FAILED" and out["response"] == "같은 시간에 이미 지원한 품앗이가 있어요."


# [AI 추가] 261120 FE 확인 부탁 261119 2번: 할 일이 같은 모집이 날짜만 다르게 여러 건이면 하나를 고르지 않고 후보를 보여 주며 날짜를 묻는다
WEED_DAY1 = (pm.now_kst().date() + timedelta(days=3)).isoformat()  # 오늘 기준 (말한 「N월 N일」을 올해 날짜로 읽으므로)
WEED_DAY2 = (pm.now_kst().date() + timedelta(days=6)).isoformat()
WEED_QUESTION = f"{korean_day(WEED_DAY1)}, {korean_day(WEED_DAY2)} 중 언제 가실까요?"


def weeding_list():
    def one(hid, day, place, task="풀 뽑기"):
        return {
            "help_request_id": hid, "request_version": 1, "work_date": day,
            "time_slot": {"code": "MORNING", "label": "오전"}, "start_time": "09:00", "end_time": "11:00",
            "place": place, "place_detail": None, "task": task, "task_type": "ETC", "equipment": None,
            "headcount": 3, "applied_count": 1, "request_status": {"code": "RECRUITING", "label": "모집 중"},
        }
    return [one("HR011", WEED_DAY1, "윗마을 밭"), one("HR014", WEED_DAY2, "아랫마을 밭"),
            one("HR020", WEED_DAY2, "마을회관", task="마을회관 대청소")]


@pytest.fixture
def weeding(kiosk, monkeypatch):
    monkeypatch.setattr(pm, "fetch_pumasi_list", weeding_list)
    return kiosk


def test_same_task_two_dates_lists_candidates_and_asks_date(weeding):
    weeding.apply_decision.results = [pm.PumasiApplyDecision(has_target=True, help_request_id="HR011", wants_filter=False)]
    out = weeding.say("풀 뽑는 거 갈게", route="PUMASI_APPLY")
    assert out["action"] == "pumasi_apply_selection"
    assert [p["help_request_id"] for p in out["pumasi_help_request_list"]] == ["HR011", "HR014"]
    assert out["response"].endswith(WEED_QUESTION)
    assert "마을회관 대청소" not in out["response"]
    assert out["speech"][-1] == WEED_QUESTION
    assert out["searched_help_ids"] == ["HR011", "HR014"]  # [AI 추가] 261120 E-06 이 읽어 준 순서 그대로 이 후보만 보여 준다


def test_plain_apply_full_list_has_no_searched_help_ids(weeding):  # [AI 추가] 261120 조건 없는 전체 목록이면 null (E-06 은 지금처럼 전체)
    out = weeding.say("품앗이 지원하고 싶어", route="PUMASI_APPLY")
    assert out["action"] == "pumasi_apply_selection"
    assert out.get("searched_help_ids") is None


def test_no_candidates_sends_empty_searched_help_ids(weeding):  # [AI 추가] 261120 조건에 맞는 후보 0건이면 []
    out = pm.apply_list_response(weeding_list(), pm.PumasiListFilter(task="감자 캐기"))
    assert out["action"] == "pumasi_apply_selection" and out["searched_help_ids"] == []


def test_chat_out_has_searched_help_ids():  # [AI 추가] 261120 /api/ai/chat 응답 필드 (searched_ids 와 따로)
    from app.api.ai import AIChatOut
    assert "searched_help_ids" in AIChatOut.model_fields


def test_same_task_then_day_picks_from_candidates(weeding):  # 그날에는 다른 일(대청소)도 있지만 보여 준 후보 안에서 고른다
    weeding.apply_decision.results = [pm.PumasiApplyDecision(has_target=True, help_request_id="HR011", wants_filter=False)]
    weeding.say("풀 뽑는 거 갈게", route="PUMASI_APPLY")
    out = weeding.say(f"{korean_day(WEED_DAY2)} 거 갈게", route="PUMASI_APPLY")
    assert out["action"] == "pumasi_apply_confirm"
    assert out["selected_pumasi"]["help_request_id"] == "HR014"


def test_same_task_with_place_goes_to_confirm(weeding):  # 장소로 하나를 짚었으면 바로 확인
    weeding.apply_decision.results = [pm.PumasiApplyDecision(has_target=True, help_request_id="HR014", wants_filter=False)]
    out = weeding.say("아랫마을 밭 풀 뽑는 거 갈게", route="PUMASI_APPLY")
    assert out["action"] == "pumasi_apply_confirm"
    assert out["selected_pumasi"]["help_request_id"] == "HR014"


def test_same_dates_question_needs_same_task_and_distinct_days():
    items = weeding_list()
    assert pm.same_task_dates_question(items[:2]) == WEED_QUESTION
    assert pm.same_task_dates_question(items) is None  # 할 일이 다르면 번호·이름으로 묻는다
    assert pm.same_task_dates_question([items[0], dict(items[0], help_request_id="HR099")]) is None  # 같은 날 두 건


# [AI 추가] 261120 FE 확인 부탁 261119 4번: 말한 모집이 없으면 두 말 모두 「지금은 감자 캐기 모집이 없어요」 + 지원 가능 목록(E-06)
NO_POTATO = "지금은 감자 캐기 모집이 없어요."


@pytest.mark.parametrize("decision", [
    {"has_target": True, "help_request_id": None, "wants_filter": False},   # LLM: 목표는 있는데 목록에 없음 (예전: PUMASI_APPLY_NOT_FOUND, 화면 그대로)
    {"has_target": False, "help_request_id": None, "wants_filter": False},  # LLM: 대상 없음 (예전: 안내 없이 전체 목록)
])
@pytest.mark.parametrize("text", ["감자 캐는 거 갈게", "감자 캐는 품앗이 지원할래"])
def test_missing_task_lists_with_notice(weeding, text, decision):
    weeding.apply_decision.results = [pm.PumasiApplyDecision(**decision)]
    out = weeding.say(text, route="PUMASI_APPLY")
    assert out["action"] == "pumasi_apply_selection"
    assert out["response"].startswith(NO_POTATO + "\n지금 지원할 수 있는 품앗이입니다.")
    assert out["speech"][0] == NO_POTATO
    assert len(out["pumasi_help_request_list"]) == 3 and out.get("searched_help_ids") is None  # 전체 목록


def test_unknown_id_lists_with_notice(weeding):  # 목록에 없는 ID
    out = weeding.say("HR999 지원할래", route="PUMASI_APPLY")
    assert out["action"] == "pumasi_apply_selection"
    assert out["response"].startswith("말씀하신 품앗이는 지금 모집이 없어요.")


def test_apply_task_name_matches_chip():
    from app.ai.keywords import apply_task_name
    assert apply_task_name("감자 캐는 품앗이 지원할래") == "감자 캐기"
    assert apply_task_name("품앗이 하나 해볼까") is None
