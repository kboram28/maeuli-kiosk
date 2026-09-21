"""시각 규칙 (명세서 v14 1장): 서버 시각은 Asia/Seoul 기준, 응답은 +09:00 형식.

DB에는 timestamptz로 저장하고, 응답으로 내보낼 때만 KST로 바꿉니다.
"""
from datetime import date, datetime, timezone
from zoneinfo import ZoneInfo

KST = ZoneInfo("Asia/Seoul")
_WEEKDAYS = ["월요일", "화요일", "수요일", "목요일", "금요일", "토요일", "일요일"]


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def now_kst() -> datetime:
    return datetime.now(KST)


def to_kst_iso(dt: datetime | None) -> str | None:
    """응답용: 2026-09-25T09:00:00+09:00"""
    if dt is None:
        return None
    return dt.astimezone(KST).isoformat(timespec="seconds")


def weekday_label(d: date) -> str:
    return _WEEKDAYS[d.weekday()]