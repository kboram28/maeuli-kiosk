import uuid
from datetime import date, datetime, timezone

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_session
from app.core.errors import AppError
from app.core.redis_client import redis_client
from app.core.security import verify_secret
from app.models import KioskDevice, KioskSession, Member, Village

router = APIRouter()

SESSION_TTL = 60 * 30          # 30분
MAX_PIN_FAILED = 5


def _key(session_id) -> str:
    return f"session:{session_id}"


class SessionStartIn(BaseModel):
    device_id: uuid.UUID


class SessionStartOut(BaseModel):
    session_id: uuid.UUID
    village_id: uuid.UUID
    village_name: str
    names: list[str]


class VerifyIn(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    birth_date: date
    pin: str = Field(pattern=r"^\d{4}$")


class VerifyOut(BaseModel):
    session_id: uuid.UUID
    member_id: uuid.UUID
    name: str
    identity_status: str


@router.post("/sessions", response_model=SessionStartOut, tags=["session"])
async def start_session(body: SessionStartIn, db: AsyncSession = Depends(get_session)):
    """화면 터치로 세션을 시작하고, 이름 고르기 목록을 함께 내려줍니다."""
    device = await db.get(KioskDevice, body.device_id)
    if device is None or device.device_status != "ACTIVE":
        raise AppError("DEVICE_NOT_REGISTERED", "등록되지 않은 단말입니다.", 403)

    village = await db.get(Village, device.village_id)

    session = KioskSession(
        session_id=uuid.uuid4(), device_id=device.device_id,
        village_id=village.village_id, identity_status="unverified",
        trigger="touch", input_mode="TOUCH",
    )
    db.add(session)
    await db.commit()

    rows = await db.execute(
        select(Member.name)
        .where(Member.village_id == village.village_id,
               Member.registration_status == "REGISTERED")
        .distinct().order_by(Member.name)
    )
    names = [r[0] for r in rows]

    await redis_client.hset(_key(session.session_id), mapping={
        "identity_status": "unverified",
        "village_id": str(village.village_id),
    })
    await redis_client.expire(_key(session.session_id), SESSION_TTL)

    return SessionStartOut(session_id=session.session_id,
                           village_id=village.village_id,
                           village_name=village.village_name, names=names)


@router.post("/sessions/{session_id}/verify", response_model=VerifyOut, tags=["session"])
async def verify_identity(session_id: uuid.UUID, body: VerifyIn,
                          db: AsyncSession = Depends(get_session)):
    """생년월일 + 비밀번호 4자리로 본인을 확인합니다."""
    state = await redis_client.hgetall(_key(session_id))
    if not state:
        raise AppError("SESSION_INVALID", "세션이 만료되었습니다. 처음부터 다시 해주세요.", 401)

    result = await db.execute(
        select(Member).where(
            Member.village_id == uuid.UUID(state["village_id"]),
            Member.name == body.name,
            Member.birth_date == body.birth_date,
        )
    )
    member = result.scalar_one_or_none()

    if member is None or not verify_secret(body.pin, member.pin_hash):
        fail_key = f"fail:{session_id}"
        fails = await redis_client.incr(fail_key)
        await redis_client.expire(fail_key, SESSION_TTL)
        remaining = max(MAX_PIN_FAILED - fails, 0)
        if remaining == 0:
            raise AppError("ACCOUNT_LOCKED",
                           "여러 번 틀려서 잠겼습니다. 이장님께 말씀해 주세요.", 423)
        raise AppError("IDENTITY_FAILED", "생년월일 또는 비밀번호가 맞지 않습니다.",
                       401, {"remaining_attempts": remaining})

    session = await db.get(KioskSession, session_id)
    session.member_id = member.member_id
    session.identity_status = "verified"
    session.identity_method = "PIN"
    await db.commit()

    await redis_client.hset(_key(session_id), mapping={
        "identity_status": "verified", "member_id": str(member.member_id),
    })
    await redis_client.expire(_key(session_id), SESSION_TTL)
    await redis_client.delete(f"fail:{session_id}")

    return VerifyOut(session_id=session_id, member_id=member.member_id,
                     name=member.name, identity_status="verified")


@router.post("/sessions/{session_id}/end", tags=["session"])
async def end_session(session_id: uuid.UUID, reason: str = "button",
                      db: AsyncSession = Depends(get_session)):
    session = await db.get(KioskSession, session_id)
    if session is None:
        raise AppError("SESSION_INVALID", "세션을 찾을 수 없습니다.", 404)

    session.ended_at = datetime.now(timezone.utc)
    session.end_reason = reason
    await db.commit()
    await redis_client.delete(_key(session_id), f"fail:{session_id}")
    return {"session_id": session_id, "ended": True}