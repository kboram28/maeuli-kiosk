"""/api/ai/keywords 의 칩 (02 확인 단계) — 최대 3개, 지금 단계 칸부터, heard / guessed. [AI 추가] 261105

  docker compose exec api python -m pytest tests/test_keywords_chips.py
"""
from datetime import datetime

import pytest

from app.ai import keywords as kw
from app.ai.nodes import pumasi as pm
from app.ai.services import korean_dates  # [AI 추가] 261111


@pytest.fixture(autouse=True)
def today_is_nov_4(monkeypatch):
    monkeypatch.setattr(pm, "now_kst", lambda: datetime(2026, 11, 4, 10, 0))
    monkeypatch.setattr(korean_dates, "now_kst", lambda: datetime(2026, 11, 4, 10, 0))  # [AI 추가] 261111 날짜 계산은 korean_dates

def chips(text, screen=None):
    return [(c["text"], c["source"]) for c in kw.extract_keywords(text, screen)["chips"]]

def test_day_only_gets_month_as_guessed():
    assert chips("7일 마을회관 2명", "E-02") == [("11월 7일", "guessed"), ("마을회관", "heard"), ("2명", "heard")]  # [AI 수정] 261106 「제초」는 이제 할 일 칩이라 뺐다

def test_full_date_is_heard():
    assert chips("11월 7일 제초", "E-02d") == [("11월 7일", "heard"), ("풀 뽑기", "guessed")]  # [AI 수정] 261106 할 일 칩 [AI 수정] 261111 6단계: 날짜 화면은 E-02d

def test_task_step_puts_task_first():  # [AI 추가] 261111 6단계: E-02 는 할 일 화면
    assert chips("11월 7일 제초", "E-02") == [("풀 뽑기", "guessed"), ("11월 7일", "heard")]

def test_deadline_is_not_turned_into_date():
    assert chips("17일까지 모집", "E-02") == [("17일", "heard")]

def test_current_step_first():
    # [AI 수정] 261111 6단계: E-03 은 시간만, 장소는 E-03p
    assert chips("2명 7일 오전 마을회관", "E-03") == [("오전", "heard"), ("2명", "heard"), ("11월 7일", "guessed")]
    assert chips("2명 7일 오전 마을회관", "E-03p")[0] == ("마을회관", "heard")
    assert chips("7일 오전 마을회관 2명", "E-03a")[0] == ("2명", "heard")

def test_at_most_three():
    assert len(chips("7일 오전 마을회관 2명", "E-02")) == 3

def test_market_unit_becomes_count():
    assert chips("계란 두 판 줘", "D-01") == [("계란", "heard"), ("2개", "guessed")]
    assert chips("라면 세 개 줘") == [("라면", "heard"), ("3개", "heard")]

def test_domain_word_is_not_a_chip():
    assert chips("이장님 공지 보여줘") == [("이장님", "heard")]

def test_day_only_outside_request_stays_as_said():  # 「7일」 규칙은 모집할 때만
    assert chips("7일 품앗이 보여줘", "E-06") == [("7일", "heard")]


# ── 확인 음성 (confirm_text) ── [AI 추가] 261105 FE 요청 5-1
def confirm(text, screen=None):
    return kw.extract_keywords(text, screen)["confirm_text"]

@pytest.mark.parametrize("text, screen, expected", [
    ("계란 두 판 줘", "D-01", "계란 2개 담을까요?"),
    ("계란 빼 줘", "D-02", "장바구니에서 계란을 뺄까요?"),
    ("계란 하나 더", "D-02", "계란을 1개 더 담을까요?"),
    ("9월 30일 계란 취소해 줘", "D-06", "9월 30일 계란을 취소할까요?"),
    ("계란 안 살래", "D-06", "계란 주문을 취소할까요?"),
    ("계란 하나만 할래", "D-06", "계란을 1개로 바꿀까요?"),
    ("계란", "D-01", "계란을 어떻게 할까요?"),
    ("7일 마을회관", "E-02", "11월 7일 토요일, 마을회관에서 모집할까요?"),  # [AI 수정] 261106 할 일이 있는 문장은 test_task_and_number
    ("11월 7일 토요일", "E-02", "11월 7일 토요일에 모집할까요?"),
    ("오전 마을회관", "E-03", "오전에 마을회관에서 모집할까요?"),
    ("하루 종일 경로당", "E-03", "하루 종일 경로당에서 모집할까요?"),
    ("두 명", "E-03a", "2명 모집할까요?"),
])
def test_confirm_sentence(text, screen, expected):
    assert confirm(text, screen) == expected

def test_weekday_mismatch_keeps_date_question():  # 요일이 다르면 11/04 날짜 확인 문장
    assert confirm("7일 수요일 제초", "E-02") == "11월 7일은 토요일이에요. 맞나요?"

@pytest.mark.parametrize("text, screen", [
    ("계란 언제 와", None),            # 묻는 말: 확인할 동작이 없다
    ("이장님 공지 보여줘", None),       # 공지는 아직 만들지 않는다
    # [AI 수정] 261119 「감자 캐는 거 갈게」(E-06)는 이제 지원 확인 문장을 읽는다 -> test_apply_confirm
    ("둘만 와도 돼", "E-03a"),          # 품앗이에서는 단위 없는 수를 개수로 읽지 않는다
    ("음", "D-01"),                     # 칩이 없으면 소리 없음
])
def test_no_confirm_sentence(text, screen):
    assert confirm(text, screen) is None


# ── 할 일·번호·동작만 말함 ── [AI 추가] 261106 FE 회신(남은 4건 우선순위·5-4)
@pytest.mark.parametrize("text, screen, expected_chips, expected", [
    # [AI 수정] 261111 6단계: 날짜 칩이 먼저인 화면은 E-02d
    ("7일 마을회관 제초", "E-02d", [("11월 7일", "guessed"), ("마을회관", "heard"), ("풀 뽑기", "guessed")],  # 날짜 다음은 말한 순서
     "11월 7일 토요일, 마을회관에서 풀 뽑기를 모집할까요?"),
    ("7일 풀 뽑기", "E-02d", [("11월 7일", "guessed"), ("풀 뽑기", "heard")], "11월 7일 토요일, 풀 뽑기를 모집할까요?"),
    ("11월 7일 고추 따는 거 모집", "E-02d", [("11월 7일", "heard"), ("거두기", "guessed")], "11월 7일 토요일, 거두기를 모집할까요?"),
    ("2번", "D-06", [("2번", "heard")], "2번 물건을 취소할까요?"),
    ("두 번째 거 취소", "D-06", [("2번", "heard")], "2번 물건을 취소할까요?"),
    ("2번 하나만 할래", "D-06", [("2번", "heard"), ("1개", "heard")], "2번 물건을 1개로 바꿀까요?"),
])
def test_task_and_number(text, screen, expected_chips, expected):
    out = kw.extract_keywords(text, screen)
    assert [(c["text"], c["source"]) for c in out["chips"]] == expected_chips
    assert out["confirm_text"] == expected

@pytest.mark.parametrize("text, screen, expected", [
    ("취소해 줘", "D-06", "무엇을 취소할까요?"),
    ("바꿔 줘", "D-06", "무엇을 바꿀까요?"),
    ("빼 줘", "D-02", "장바구니에서 무엇을 뺄까요?"),
    ("담아 줘", "D-01", "무엇을 담을까요?"),
    ("모집할래", "E-02", "무엇을 모집할까요?"),
    ("취소해 줘", None, None),   # 화면도 기능도 모르면 못 알아들음
    ("두 번 말했어", "D-01", None),  # 번호는 D-06 에서만
])
def test_action_only(text, screen, expected):
    out = kw.extract_keywords(text, screen)
    assert out["chips"] == [] and out["confirm_text"] == expected

# [AI 수정] 261119 FE 회신 B안: 함께하기(지원)는 「~ 품앗이를 찾아서 지원할까요?」. 확정은 /ai/chat 의 「지원하시겠어요?」
@pytest.mark.parametrize("text, expected_chips, expected", [
    ("감자 캐는 거 갈게", [("감자 캐기", "guessed")], "감자 캐기 품앗이를 찾아서 지원할까요?"),  # 품앗이 화면: 상품 「감자」가 아니다
    ("고추 따는 거 내가 할게", [("고추 따기", "guessed")], "고추 따기 품앗이를 찾아서 지원할까요?"),  # 상품 목록에 없는 작물
    ("제초하는 거 도와줄게", [("풀 뽑기", "guessed")], "풀 뽑기 품앗이를 찾아서 지원할까요?"),
])
def test_apply_confirm_on_pumasi_screen(text, expected_chips, expected):
    out = kw.extract_keywords(text, "E-06")
    assert out["intent"] == "PUMASI_APPLY"
    assert [(c["text"], c["source"]) for c in out["chips"]] == expected_chips
    assert out["confirm_text"] == expected

@pytest.mark.parametrize("text, expected_chips, expected", [  # 「품앗이」를 말하면 화면과 상관없이
    ("감자 캐기 품앗이 지원할래", [("감자 캐기", "heard")], "감자 캐기 품앗이를 찾아서 지원할까요?"),
    ("품앗이 지원할래", [], "지원할 품앗이를 찾아볼까요?"),
])
@pytest.mark.parametrize("screen", ["E-06", "A-01", None])
def test_apply_confirm_said_pumasi(text, screen, expected_chips, expected):
    out = kw.extract_keywords(text, screen)
    assert out["intent"] == "PUMASI_APPLY"
    assert [(c["text"], c["source"]) for c in out["chips"]] == expected_chips
    assert out["confirm_text"] == expected

# [AI 추가] 261119 화면도 「품앗이」 「장터」도 없이 할 일 말을 하면 장터인지 품앗이인지 짐작하지 않는다 ([맞아요] 뒤 supervisor 가 나눈다)
@pytest.mark.parametrize("text, expected", [
    ("감자 캐는 거 갈게", "감자를 어떻게 할까요?"),
    ("감자 캐는 거 취소할래", "감자를 어떻게 할까요?"),  # 장터 「감자 주문을 취소할까요?」로 짐작하지 않는다
    ("수확한 감자 살래", "감자를 어떻게 할까요?"),
    ("제초하는 거 도와줄게", None),  # 칩이 없으면 소리 없음
])
@pytest.mark.parametrize("screen", ["A-01", None])
def test_ambiguous_market_or_pumasi_does_not_guess(text, screen, expected):
    out = kw.extract_keywords(text, screen)
    assert out["intent"] is None and out["confirm_text"] == expected

@pytest.mark.parametrize("text, screen, intent, expected", [  # 할 일 말이 없거나 화면·말로 정해지면 지금처럼
    ("감자 두 개 줘", "A-01", "MARKET_PURCHASE", "감자 2개 담을까요?"),
    ("감자 주문 취소해 줘", "A-01", "MARKET_CANCEL", "감자 주문을 취소할까요?"),
    ("감자 살래", "D-01", "MARKET_PURCHASE", "감자를 어떻게 할까요?"),
    ("장터에서 수확한 감자 살래", "A-01", "MARKET_PURCHASE", "감자를 어떻게 할까요?"),
])
def test_clear_market(text, screen, intent, expected):
    out = kw.extract_keywords(text, screen)
    assert out["intent"] == intent and out["confirm_text"] == expected

@pytest.mark.parametrize("text", ["감자 두 개 살래", "품앗이 지원한 거 보여줘"])
def test_not_apply(text):  # 할 일 없이 산다는 말 · 지원 내역은 지원이 아니다
    assert kw.extract_keywords(text, "A-01")["intent"] != "PUMASI_APPLY"

# ── 시간 칩: 시각은 화면과 같은 읽기 (FE 261111 요청) ── [AI 추가] 261112
@pytest.mark.parametrize("text, expected_chip, expected", [
    ("오전 10시부터 오전 11시까지", ("오전 10시 ~ 오전 11시", "heard"), "오전 10시부터 오전 11시까지 모집할까요?"),  # 11/11 로그: 「오전에 오전에」
    ("오후 2시부터 5시까지", ("오후 2시 ~ 오후 5시", "guessed"), "오후 2시부터 오후 5시까지 모집할까요?"),
    ("밤 10시부터 새벽 2시까지", ("오후 10시 ~ 다음 날 오전 2시", "guessed"), "오후 10시부터 다음 날 오전 2시까지 모집할까요?"),
    ("열한 시 반부터 열두 시까지", ("오전 11시 30분 ~ 낮 12시", "guessed"), "오전 11시 30분부터 낮 12시까지 모집할까요?"),
    ("10시", ("오전 10시", "guessed"), "오전 10시에 모집할까요?"),
    ("오전에 오전에", ("오전", "heard"), "오전에 모집할까요?"),  # 같은 시간대 낱말은 하나만
])
def test_time_chip(text, expected_chip, expected):
    out = kw.extract_keywords(text, "E-03")
    assert [(c["text"], c["source"]) for c in out["chips"]] == [expected_chip]
    assert out["confirm_text"] == expected

def test_duration_is_not_time_chip():  # 「한 시간」은 시각이 아니다
    assert kw.extract_keywords("한 시간 정도면 돼", "E-03")["chips"] == []
