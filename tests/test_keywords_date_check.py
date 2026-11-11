"""/api/ai/keywords 의 날짜 확인 — 품앗이 모집 화면에서만 02 확인 문장을 준다. [AI 추가] 261104

  docker compose exec api python -m pytest tests/test_keywords_date_check.py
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


def test_weekday_mismatch_on_request_screen():
    out = kw.extract_keywords("7일 수요일 마을회관 제초", screen="E-02")
    assert out["confirm_text"] == "11월 7일은 토요일이에요. 맞나요?"
    assert out["date_check"] == {"date": "2026-11-07", "said_weekday": "수요일", "weekday": "토요일"}
    assert out["date_invalid"] is False
    assert [k["word"] for k in out["keywords"]][:2] == ["7일", "수요일"]  # 칩은 예전대로


def test_invalid_date_on_request_screen():
    out = kw.extract_keywords("31일", screen="E-02")
    assert out["confirm_text"] == "11월 31일은 없는 날짜예요. 날짜는 내일부터 고를 수 있어요."
    assert out["date_invalid"] is True and out["date_check"] is None


def test_request_words_without_screen():  # 화면 코드가 없어도 모집하는 말이면 확인한다
    out = kw.extract_keywords("품앗이 7일 수요일에 사람 구해줘")
    assert out["intent"] == "PUMASI_REQUEST"
    assert out["date_check"]["date"] == "2026-11-07"


@pytest.mark.parametrize("text, screen", [
    ("7일 수요일 품앗이 보여줘", "E-06"),  # 품앗이 목록: 「7일」 규칙을 쓰지 않는다
    ("31일", None),
])
def test_no_check(text, screen):
    out = kw.extract_keywords(text, screen=screen)
    assert out["confirm_text"] is None and out["date_check"] is None and out["date_invalid"] is False


def test_matching_weekday_gets_plain_confirm():  # [AI 수정] 261105 요일이 맞으면 날짜는 묻지 않고 보통 확인 음성 (FE 요청 5-1)
    out = kw.extract_keywords("7일 토요일", screen="E-02")
    assert out["date_check"] is None and out["date_invalid"] is False
    assert out["confirm_text"] == "11월 7일 토요일에 모집할까요?"
