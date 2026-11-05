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
