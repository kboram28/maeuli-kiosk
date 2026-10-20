# ============================================================
# 회원 셀프 등록 — 키오스크에서 주민이 직접 신청
#   POST /api/sessions/{session_id}/member-registration
#
# [백엔드 추가] 261020 — 지자체 담당자가 회원을 대신 등록해주던 방식(API-MBR-01,
# app/api/member_admin.py)을 없애고, 주민이 키오스크에서 직접 등록하는 쪽으로
# 바꾸기로 한 팀 결정 반영. 승인 절차 없이 입력하면 바로 REGISTERED.
# 마을은 따로 입력받지 않는다 — 이 세션을 연 단말(X-Kiosk-Key)이 이미 어느 마을
# 것인지 정해져 있어서, 그 값을 그대로 쓴다.
#
# 동명이인+PIN 중복 방지, 이름 중복 확인은 app/core/member_rules.py — 관리자 등록
# (member_admin.py)과 같은 규칙을 그대로 쓴다.
# ============================================================
import uuid
from datetime import date

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import write_audit
from app.core.crypto import encrypt_text
from app.core.db import get_session
from app.core.kiosk import require_valid_session
from app.core.member_rules import check_pin, duplicate_member_error, find_name_birth_duplicate
from app.core.security import hash_secret
from app.models.mvp import Member

router = APIRouter(tags=["member_registration"])


class MemberRegistrationIn(BaseModel):
    name: str
    birth_date: date
    gender: str | None = None
    phone: str | None = None
    pin: str = Field(pattern=r"^\d{4}$")
    # 같은 마을·이름·생년월일 회원이 이미 있어도(동명이인일 수 있음) 한 번 더 확인하면
    # 등록을 진행한다 — 관리자 등록(API-MBR-01)과 같은 패턴.
    confirmed: bool = False


class MemberRegistrationOut(BaseModel):
    member_id: uuid.UUID
    registration_status: str
    sentences: list[str]


@router.post("/sessions/{session_id}/member-registration", response_model=MemberRegistrationOut,
             status_code=201, summary="키오스크 셀프 회원 등록")
async def register_self(session_id: uuid.UUID, data: MemberRegistrationIn,
                        state: dict = Depends(require_valid_session),
                        db: AsyncSession = Depends(get_session)):
    village_id = uuid.UUID(state["village_id"])

    existing = await find_name_birth_duplicate(db, village_id, data.birth_date, data.name)
    if existing and not data.confirmed:
        raise duplicate_member_error(existing.member_id)

    await check_pin(db, village_id, data.birth_date, data.pin)

    member = Member(
        member_id=uuid.uuid4(), village_id=village_id, name=encrypt_text(data.name),
        birth_date=data.birth_date, gender=data.gender,
        phone=encrypt_text(data.phone) if data.phone else None,
        registration_status="REGISTERED", pin_hash=hash_secret(data.pin),
    )
    db.add(member)
    await db.flush()
    write_audit(db, stage="SAVE", actor_type="MEMBER", result="SUCCESS",
                session_id=session_id, member_id=member.member_id,
                target_type="member", target_id=str(member.member_id))
    await db.commit()

    return MemberRegistrationOut(
        member_id=member.member_id, registration_status=member.registration_status,
        sentences=["등록됐어요.", "이제부터 생년월일이랑 번호로 확인하실 수 있어요."])
