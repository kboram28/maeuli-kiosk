"""대화로 받은 말(발화)을 값으로 바꾸는 도구 (명세서 v15 1.1 초안 흐름: 상대 시간 변환).

모델이 넘긴 "내일", "9월 25일", "다음 주 월요일", "아침", "두 명" 같은 말을 백엔드가 날짜·시간대·인원으로 바꾼다.
해석할 수 없으면 None 을 돌려주고, 초안 API 가 다시 물어보게(reprompt) 한다.
"""
import re
from datetime import date, timedelta

WEEKDAYS = "월화수목금토일"
WEEKDAY_LABELS = ["월", "화", "수", "목", "금", "토", "일"]

_SLOT_WORDS = {
    "ALL_DAY": ("종일", "하루 종일", "온종일", "하루종일", "하루 내내"),
    "MORNING": ("오전", "아침", "새벽"),
    "AFTERNOON": ("오후", "저녁", "점심 이후"),
}
_KOREAN_NUMBERS = {"한": 1, "하나": 1, "두": 2, "둘": 2, "세": 3, "셋": 3, "네": 4, "넷": 4,
                   "다섯": 5, "여섯": 6, "일곱": 7, "여덟": 8, "아홉": 9, "열": 10}


def parse_work_date(value: str | None, today: date) -> date | None:
    """'2026-09-25', '내일', '모레', '9월 25일', '25일', '다음 주 월요일', '금요일' -> date. 못 읽으면 None."""
    if not value:
        return None
    text = value.strip()

    m = re.fullmatch(r"(\d{4})-(\d{1,2})-(\d{1,2})", text)
    if m:
        try:
            return date(int(m[1]), int(m[2]), int(m[3]))
        except ValueError:
            return None

    for word, days in (("오늘", 0), ("내일", 1), ("모레", 2), ("글피", 3)):
        if text.startswith(word):
            return today + timedelta(days=days)

    m = re.search(r"(\d{1,2})\s*월\s*(\d{1,2})\s*일", text)
    if m:
        month, day = int(m[1]), int(m[2])
        try:
            d = date(today.year, month, day)
            return d if d >= today else date(today.year + 1, month, day)
        except ValueError:
            return None

    m = re.fullmatch(r"(\d{1,2})\s*일", text)
    if m:
        day = int(m[1])
        try:
            d = date(today.year, today.month, day)
            if d >= today:
                return d
            year, month = (today.year + 1, 1) if today.month == 12 else (today.year, today.month + 1)
            return date(year, month, day)
        except ValueError:
            return None

    m = re.search(r"(다다음\s*주|다음\s*주|이번\s*주)?\s*([월화수목금토일])\s*요일", text)
    if m:
        target = WEEKDAYS.index(m[2])
        week_start = today - timedelta(days=today.weekday())      # 이번 주 월요일
        prefix = (m[1] or "").replace(" ", "")
        if prefix == "다음주":
            return week_start + timedelta(days=7 + target)
        if prefix == "다다음주":
            return week_start + timedelta(days=14 + target)
        if prefix == "이번주":
            return week_start + timedelta(days=target)
        # 주를 말하지 않으면 오늘 이후 가장 가까운 그 요일
        ahead = (target - today.weekday()) % 7 or 7
        return today + timedelta(days=ahead)
    return None


def parse_time_slot(value: str | None) -> str | None:
    """'오전' '아침' -> MORNING, '오후' -> AFTERNOON, '종일' -> ALL_DAY. 코드(MORNING 등)도 그대로 받는다."""
    if not value:
        return None
    text = value.strip()
    if text in ("MORNING", "AFTERNOON", "ALL_DAY"):
        return text
    # '하루 종일'처럼 겹치는 말은 종일을 먼저 본다
    for code in ("ALL_DAY", "MORNING", "AFTERNOON"):
        if any(word in text for word in _SLOT_WORDS[code]):
            return code
    return None


def parse_headcount(value) -> int | None:
    """3, '3', '3명', '두 명', '한 분' -> int. 못 읽으면 None."""
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value
    text = str(value).strip()
    m = re.search(r"\d+", text)
    if m:
        return int(m.group())
    for word, number in sorted(_KOREAN_NUMBERS.items(), key=lambda kv: -len(kv[0])):
        if text.startswith(word):
            return number
    return None


def format_date_korean(d: date) -> str:
    """9월 25일(목)"""
    return f"{d.month}월 {d.day}일({WEEKDAY_LABELS[d.weekday()]})"


def josa(word: str, with_batchim: str, without_batchim: str) -> str:
    """받침에 맞는 조사를 붙인다. josa('파스', '은', '는') -> '파스는', josa('김', '은', '는') -> '김은'"""
    if not word:
        return word
    ch = word.strip()[-1]
    if "가" <= ch <= "힣":
        return word + (with_batchim if (ord(ch) - 0xAC00) % 28 else without_batchim)
    return word + without_batchim
