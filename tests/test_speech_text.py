"""읽기용 문장 변환(app/core/speech_text.py) 단위 테스트. 서버·DB 없이 돈다:
  python -m pytest tests/test_speech_text.py --noconftest
"""
import re

import pytest

from app.core.speech_text import read_native, read_sino, to_speech_text


@pytest.mark.parametrize("number, expected", [
    (0, "영"), (1, "일"), (10, "십"), (11, "십일"), (110, "백십"), (1980, "천구백팔십"),
    (2026, "이천이십육"), (7000, "칠천"), (10000, "만"), (13470, "만삼천사백칠십"),
    (21000, "이만천"), (100000, "십만"), (1230000, "백이십삼만"), (100000000, "일억"),
])
def test_read_sino(number, expected):
    assert read_sino(number) == expected


@pytest.mark.parametrize("number, expected", [
    (1, "한"), (2, "두"), (3, "세"), (4, "네"), (10, "열"), (12, "열두"),
    (20, "스무"), (21, "스물한"), (30, "서른"), (99, "아흔아홉"), (100, "백"),
])
def test_read_native(number, expected):
    assert read_native(number) == expected


@pytest.mark.parametrize("text, expected", [
    # 금액
    ("예상 합계는 약 13,470원이에요.", "예상 합계는 약 만삼천사백칠십원이에요."),
    ("약 7,000원", "약 칠천원."),
    ("약 21,000원", "약 이만천원."),
    ("1,234,000원", "백이십삼만사천원."),
    # 날짜
    ("1980년 3월 2일", "천구백팔십년 삼월 이일."),
    ("2026-10-05", "이천이십육년 시월 오일."),
    ("6월 10일 방문", "유월 십일 방문."),
    # 물건과 단위
    ("우유 2팩", "우유 두 팩."),
    ("계란 1판", "계란 한 판."),
    ("조미김 1묶음", "조미김 한 묶음."),
    ("쌀 1포대", "쌀 한 포대."),
    ("사과 20개", "사과 스무 개."),
    ("3개월", "삼개월."),
    ("100개입", "백개입."),
    # 시각
    ("오후 2시 30분", "오후 두 시 삼십 분."),
    ("14:30", "십사 시 삼십 분."),
    ("2시간", "두 시간."),
    # 단위와 기호
    ("간장 1.8L", "간장 일점팔리터."),
    ("쌀 10kg", "쌀 십킬로그램."),
    ("010-1234-5678", "공일공, 일이삼사, 오육칠팔."),
])
def test_to_speech_text(text, expected):
    assert to_speech_text(text) == expected


def test_market_history_response():
    text = "\n".join([
        "장터 주문 내역이에요.",
        "10월 5일 방문 (마을마트, 요청 받는 중)",
        "- 우유 4팩 (요청 접수)",
        "- 계란 1판 (요청 접수)",
        "예상 합계는 약 13,470원이에요.",
    ])
    assert to_speech_text(text) == (
        "장터 주문 내역이에요. "
        "시월 오일 방문, 마을마트, 요청 받는 중. "
        "우유 네 팩, 요청 접수. "
        "계란 한 판, 요청 접수. "
        "예상 합계는 약 만삼천사백칠십원이에요."
    )


def test_cancel_list_response():
    text = "\n".join([
        "주문하신 물건이에요.",
        "1. 10월 5일 방문 - 조미김 1묶음",
        "2. 10월 5일 방문 - 우유 2팩",
        "어떤 물건을 취소하시겠어요? 한 번에 하나씩 취소할 수 있어요.",
    ])
    assert to_speech_text(text) == (
        "주문하신 물건이에요. "
        "일번, 시월 오일 방문, 조미김 한 묶음. "
        "이번, 시월 오일 방문, 우유 두 팩. "
        "어떤 물건을 취소하시겠어요? 한 번에 하나씩 취소할 수 있어요."
    )


def test_no_digits_left():
    text = "1. 신라면 - 120g / 묶음 / 5개입 / 약 4,500원\n2026.10.05 9:00 에 3명이 12시까지 50% 010-123-4567"
    assert not re.search(r"\d", to_speech_text(text))


def test_empty():
    assert to_speech_text("") == ""
