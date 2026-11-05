"""/api/ai/keywords 의 칩 (02 확인 단계) — 최대 3개, 지금 단계 칸부터, heard / guessed. [AI 추가] 261105

  docker compose exec api python -m pytest tests/test_keywords_chips.py
"""
from datetime import datetime

import pytest

from app.ai import keywords as kw
from app.ai.nodes import pumasi as pm


@pytest.fixture(autouse=True)
def today_is_nov_4(monkeypatch):
    monkeypatch.setattr(pm, "now_kst", lambda: datetime(2026, 11, 4, 10, 0))

def chips(text, screen=None):
    return [(c["text"], c["source"]) for c in kw.extract_keywords(text, screen)["chips"]]

def test_day_only_gets_month_as_guessed():
    assert chips("7일 마을회관 제초 2명", "E-02") == [("11월 7일", "guessed"), ("마을회관", "heard"), ("2명", "heard")]

def test_full_date_is_heard():
    assert chips("11월 7일 제초", "E-02") == [("11월 7일", "heard")]

def test_deadline_is_not_turned_into_date():
    assert chips("17일까지 모집", "E-02") == [("17일", "heard")]

def test_current_step_first():
    assert chips("2명 7일 오전 마을회관", "E-03") == [("오전", "heard"), ("마을회관", "heard"), ("2명", "heard")]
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
    ("7일 마을회관 제초", "E-02", "11월 7일 토요일, 마을회관에서 모집할까요?"),
    ("11월 7일 토요일 제초", "E-02", "11월 7일 토요일에 모집할까요?"),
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
    ("감자 캐는 거 갈게", "E-06"),      # 함께하기: 할 일 칩이 아직 없다 (「감자」를 상품으로 읽지 않는다)
    ("둘만 와도 돼", "E-03a"),          # 품앗이에서는 단위 없는 수를 개수로 읽지 않는다
    ("음", "D-01"),                     # 칩이 없으면 소리 없음
])
def test_no_confirm_sentence(text, screen):
    assert confirm(text, screen) is None
