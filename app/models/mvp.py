import uuid
from datetime import date, datetime

from sqlalchemy import Boolean, Date, ForeignKey, Integer, String
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, ts_column, utcnow


def pk():
    return mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)


class Village(Base):
    __tablename__ = "village"
    village_id: Mapped[uuid.UUID] = pk()
    village_name: Mapped[str] = mapped_column(String(60))
    sigungu_code: Mapped[str] = mapped_column(String(30))
    eupmyeon_code: Mapped[str] = mapped_column(String(30))
    is_virtual: Mapped[bool] = mapped_column(Boolean, default=False)


class KioskDevice(Base):
    __tablename__ = "kiosk_device"
    device_id: Mapped[uuid.UUID] = pk()
    village_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("village.village_id"))
    device_key_hash: Mapped[str] = mapped_column(String(255))
    device_status: Mapped[str] = mapped_column(String(30), default="ACTIVE")
    issued_at: Mapped[datetime] = ts_column(default=utcnow)
    revoked_at: Mapped[datetime | None] = ts_column(nullable=True)


class AdminAccount(Base):
    __tablename__ = "admin_account"
    account_id: Mapped[uuid.UUID] = pk()
    login_id: Mapped[str] = mapped_column(String(100), unique=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    role: Mapped[str] = mapped_column(String(30))
    region_code: Mapped[str | None] = mapped_column(String(30), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = ts_column(default=utcnow)


class Member(Base):
    __tablename__ = "member"
    member_id: Mapped[uuid.UUID] = pk()
    village_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("village.village_id"))
    name: Mapped[str] = mapped_column(String(60))
    birth_date: Mapped[date] = mapped_column(Date)
    gender: Mapped[str | None] = mapped_column(String(30), nullable=True)
    registration_status: Mapped[str] = mapped_column(String(30), default="REGISTERED")
    pin_hash: Mapped[str] = mapped_column(String(255))
    pin_failed_total: Mapped[int] = mapped_column(Integer, default=0)
    account_locked_at: Mapped[datetime | None] = ts_column(nullable=True)
    name_search_key: Mapped[str] = mapped_column(String(120))
    profile_version: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = ts_column(default=utcnow)
    updated_at: Mapped[datetime] = ts_column(default=utcnow, onupdate=utcnow)


class KioskSession(Base):
    __tablename__ = "kiosk_session"
    session_id: Mapped[uuid.UUID] = pk()
    device_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("kiosk_device.device_id"))
    village_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("village.village_id"))
    member_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("member.member_id"), nullable=True)
    identity_status: Mapped[str] = mapped_column(String(30), default="unverified")
    trigger: Mapped[str] = mapped_column(String(30), default="touch")
    identity_method: Mapped[str | None] = mapped_column(String(30), nullable=True)
    input_mode: Mapped[str] = mapped_column(String(30), default="TOUCH")
    fallback_reason: Mapped[str | None] = mapped_column(String(30), nullable=True)
    started_at: Mapped[datetime] = ts_column(default=utcnow)
    ended_at: Mapped[datetime | None] = ts_column(nullable=True)
    end_reason: Mapped[str | None] = mapped_column(String(30), nullable=True)