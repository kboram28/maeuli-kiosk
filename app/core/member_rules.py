# ============================================================
# [백엔드 추가] 261020 — 회원 등록 공통 규칙(동명이인+PIN 중복 방지, 이름 중복 확인).
# 원래 app/api/member_admin.py(관리자 등록)에만 있던 걸, 키오스크 셀프 등록
# (app/api/member_registration.py)도 똑같이 써야 해서 공용으로 뺐다 — 두 곳에서
# 같은 규칙을 각자 유지하면 하나만 고치고 잊어버리는 사고가 난다.
# ============================================================
import uuid
from datetime import date

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.crypto import decrypt_text
from app.core.errors import AppError
from app.core.security import verify_secret
from app.models.mvp import Member

# 쉽게 추측되는 번호. 팀에서 더 정할 수 있게 한곳에 모아 둔다.
BLOCKED_PINS = {"0000", "1111", "2222", "3333", "4444", "5555", "6666", "7777",
                "8888", "9999", "1234", "4321", "1212", "0123"}


async def pin_collides(db: AsyncSession, village_id: uuid.UUID, birth_date: date, pin: str,
                       exclude_member_id: uuid.UUID | None = None) -> uuid.UUID | None:
    """같은 마을·같은 생년월일 회원 중 이 PIN과 이미 일치하는 사람이 있으면 그 member_id."""
    stmt = select(Member).where(Member.village_id == village_id, Member.birth_date == birth_date)
    if exclude_member_id:
        stmt = stmt.where(Member.member_id != exclude_member_id)
    candidates = (await db.execute(stmt)).scalars().all()
    for m in candidates:
        if verify_secret(pin, m.pin_hash):
            return m.member_id
    return None


def pin_not_allowed(reason: str, existing_id: uuid.UUID | None = None) -> AppError:
    return AppError("PIN_NOT_ALLOWED", 422, reason, "reprompt",
                    ["그 번호는 쓸 수 없어요.", "다른 번호로 다시 입력해 주세요."],
                    details={"existing_id": str(existing_id)} if existing_id else None)


async def check_pin(db: AsyncSession, village_id: uuid.UUID, birth_date: date, pin: str,
                    exclude_member_id: uuid.UUID | None = None) -> None:
    if pin in BLOCKED_PINS:
        raise pin_not_allowed("쉽게 추측되는 번호")
    dup = await pin_collides(db, village_id, birth_date, pin, exclude_member_id)
    if dup:
        raise pin_not_allowed("같은 마을·같은 생년월일 회원과 PIN 중복", dup)


async def find_name_birth_duplicate(db: AsyncSession, village_id: uuid.UUID, birth_date: date,
                                    name: str) -> Member | None:
    """같은 마을·생년월일·이름 회원이 이미 있으면 그 Member (이름은 암호화 저장이라 복호화해서 비교)."""
    same_birth = (await db.execute(
        select(Member).where(Member.village_id == village_id,
                             Member.birth_date == birth_date))).scalars().all()
    return next((m for m in same_birth if decrypt_text(m.name) == name), None)


def duplicate_member_error(existing_id: uuid.UUID) -> AppError:
    return AppError("DUPLICATE_REQUEST", 409, "같은 마을·이름·생년월일 회원이 이미 있음", "reprompt",
                    ["이미 등록된 회원과 이름·생년월일이 같아요.", "다른 분이면 확인하고 다시 등록해 주세요."],
                    details={"existing_id": str(existing_id)})
