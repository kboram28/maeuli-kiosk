# 목록 검색(품앗이, 공지) 에서 함께 쓰는 도구 [AI 추가] 260929
from datetime import date
from typing import Optional

from app.core.time import now_kst

WEEKDAYS = "월화수목금토일"


def today_line() -> str:  # LLM 이 "내일", "지난주" 를 실제 날짜로 바꿀 수 있도록 알려 주는 오늘 날짜
    today = now_kst().date()
    return f"오늘: {today.isoformat()} ({WEEKDAYS[today.weekday()]}요일)"


def valid_day(value) -> Optional[str]:  # "YYYY-MM-DD" 로 읽히면 그 날짜, 아니면 None
    try:
        return date.fromisoformat(str(value)[:10]).isoformat() if value else None
    except ValueError:
        return None


def normalize_date_range(date_from, date_to) -> tuple[Optional[str], Optional[str]]:
    # 날짜 형식이 틀리면 그 조건은 버린다. 시작일과 끝나는 날이 뒤바뀌었으면 바로잡는다.
    date_from, date_to = valid_day(date_from), valid_day(date_to)
    if date_from and date_to and date_from > date_to:
        date_from, date_to = date_to, date_from
    return date_from, date_to


def in_date_range(day: Optional[str], date_from: Optional[str], date_to: Optional[str]) -> bool:
    if not (date_from or date_to):
        return True
    if not day:
        return False
    if date_from and day < date_from:
        return False
    if date_to and day > date_to:
        return False
    return True


def compact(value) -> str:  # "마을 회관" 과 "마을회관" 을 같게 보도록 공백을 뺀다
    return "".join(str(value or "").split())


def matches_keywords(text: str, include: list[str], exclude: list[str] = (), require_all: bool = False) -> bool:  # [AI 추가] 261011
    # LLM 이 발화에서 뽑은 검색어로 목록을 거른다. include 는 하나라도 들어 있어야 하고, exclude 는 하나도 없어야 한다.
    # 검색어 사전 없이 제목·요약 등에 그 말이 들어 있는지만 본다 (공지·장터·품앗이 목록에 함께 쓸 수 있다)
    # [AI 추가] 261125 require_all=True 면 include 가 모두 들어 있어야 한다 (공지 하나를 이름으로 가리킬 때 먼저 쓴다)
    text = compact(text)
    hits = [compact(k) in text for k in include]
    return (
        (not include or (all(hits) if require_all else any(hits)))  # [AI 수정] 261109 하나라도 맞으면 (전부 → 하나라도)
        and not any(compact(k) in text for k in exclude)
    )


def korean_day(iso_day: str) -> str:
    d = date.fromisoformat(iso_day)
    return f"{d.month}월 {d.day}일"


def describe_date_range(date_from: Optional[str], date_to: Optional[str]) -> Optional[str]:
    # 예: "9월 25일", "9월 25일~9월 30일", "9월 25일 이후", "9월 30일까지"
    if date_from and date_from == date_to:
        return korean_day(date_from)
    if date_from and date_to:
        return f"{korean_day(date_from)}~{korean_day(date_to)}"
    if date_from:
        return f"{korean_day(date_from)} 이후"
    if date_to:
        return f"{korean_day(date_to)}까지"
    return None
