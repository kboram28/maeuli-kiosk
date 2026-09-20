from datetime import datetime, timezone

from sqlalchemy import DateTime
from sqlalchemy.orm import DeclarativeBase, mapped_column


class Base(DeclarativeBase):
    pass


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def ts_column(**kwargs):
    """모든 시각 컬럼은 timezone-aware UTC로 저장합니다."""
    return mapped_column(DateTime(timezone=True), **kwargs)