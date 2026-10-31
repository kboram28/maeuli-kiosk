# ============================================================
# 회원 관리 — 명세서 v15 API-MBR-01·02·03·05 (지자체 담당자 전용)
#   POST /api/admin/members                      회원 등록
#   GET  /api/admin/members                       회원 목록
#   GET  /api/admin/members/{memberId}            회원 상세
#   POST /api/admin/members/{memberId}/pin-resets 비밀번호 초기화·잠금 해제
#
# [범위] 명세서 1.5 #42(G3 범위 조정): "회원 정보는 이름·생년월일·마을 등 최소
# 항목만 쓰고 11종 분류(member_category_value)는 G5"라서, 그 11종 분류·동의·
# 출처 추적(member_contact·consent·member_history)은 이번에 안 만든다.
# API-MBR-04(분류값 갱신)도 그 11종 분류 얘기라 같이 뺐다.
#
# [백엔드 수정] 261020 — 지자체 담당자가 회원을 직접 등록해주던 방식을 없애고
# 키오스크 셀프 등록(app/api/member_registration.py)으로 바꾸기로 해서, 동명이인+PIN
# 중복 방지·이름 중복 확인 로직을 app/core/member_rules.py로 빼서 두 곳이 같이 쓴다.
# 이 라우터(관리자 등록)는 당분간 남겨두지만(기존 회원 조회·PIN 초기화는 계속 필요),
# 신규 등록은 실제로는 셀프 등록 쪽이 주 경로가 된다.
# ============================================================
import hashlib
import json as _json
import uuid
from datetime import date

from fastapi import APIRouter, Depends, Header, Query
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.admin_auth import accessible_villages, require_roles
from app.core.audit import write_audit
from app.core.crypto import decrypt_text, encrypt_text  # [백엔드 추가] 261019
from app.core.db import get_session
from app.core.errors import AppError, validation_failed
from app.core.member_rules import (  # [백엔드 추가] 261020
    check_pin, duplicate_member_error, find_name_birth_duplicate, normalize_phone,
)
from app.core.redis_client import redis_client
from app.core.security import hash_secret, verify_secret
from app.models.mvp import (
    AdminAccount,
    DeviceMemberLock,
    InfoChangeRequest,
    Member,
    Village,
)

router = APIRouter(prefix="/admin/members", tags=["members"])


# 동명이인+PIN 중복 검사·이름 중복 확인은 app/core/member_rules.py로 옮김(셀프 등록과 공유).


# ── Idempotency-Key (같은 키·같은 내용이면 재처리 없이 저장된 응답을 그대로) ──
async def _idempotency_replay(key: str | None, payload: dict) -> dict | None:
    if not key:
        return None
    digest = hashlib.sha256(_json.dumps(payload, sort_keys=True, default=str).encode()).hexdigest()
    cached = await redis_client.get(f"idemp:members:{key}")
    if not cached:
        return None
    cached = _json.loads(cached)
    if cached["digest"] != digest:
        raise AppError("IDEMPOTENCY_KEY_REUSED", 409, "같은 Idempotency-Key, 다른 내용", "none",
                       ["잠시 뒤 다시 시도해 주세요."])
    return cached["response"]


async def _idempotency_save(key: str | None, payload: dict, response: dict) -> None:
    if key:
        digest = hashlib.sha256(_json.dumps(payload, sort_keys=True, default=str).encode()).hexdigest()
        await redis_client.set(f"idemp:members:{key}",
                               _json.dumps({"digest": digest, "response": response}, default=str),
                               ex=24 * 3600)


# ── 권한: 지자체 담당자, 자기 담당 지역의 마을만 ────────────
async def _check_village_scope(db: AsyncSession, account: AdminAccount, village_id: uuid.UUID) -> None:
    villages = await accessible_villages(db, account)
    if village_id not in {v.village_id for v in villages}:
        raise AppError("SCOPE_DENIED", 403, "담당 지역 밖 마을", "none", ["담당 지역이 아니에요."])


# ── 요청·응답 모양 ─────────────────────────────────────────
class MemberRegisterIn(BaseModel):
    name: str
    village_id: uuid.UUID
    birth_date: date
    gender: str | None = None
    # [백엔드 추가] 261030 — FE 요청: 이게 없으면 전화번호+PIN 로그인(ACC-03)이 되는
    # 회원을 못 만든다. 셀프 등록(member_registration.py)과 같은 형식 검증.
    phone: str = Field(min_length=9, max_length=20)
    pin: str = Field(pattern=r"^\d{4}$")
    # [백엔드 수정] 261013 — 이름·생년월일이 같다고 무조건 거절하면 진짜 동명이인+생일
    # 같은 두 사람을 등록 자체를 못 하게 막아버린다. 그래서 확인(confirmed=true) 없이
    # 처음 시도했을 때만 "이미 있는데 맞냐"고 한 번 묻고, 확인하면 등록을 진행한다.
    # (실제 구분이 안 되는 상황은 PIN까지 겹칠 때뿐이라, 그건 그대로 막는다.)
    confirmed: bool = False


class MemberRegisterOut(BaseModel):
    member_id: uuid.UUID
    profile_version: int
    registration_status: str


class MemberListItemOut(BaseModel):
    member_id: uuid.UUID
    name: str
    village_name: str
    birth_year: int
    registration_status: str
    locked: bool


class MembersOut(BaseModel):
    items: list[MemberListItemOut]
    next_cursor: str | None


class PinStatusOut(BaseModel):
    locked: bool
    pin_failed_total: int
    account_locked_at: str | None


class MemberDetailOut(BaseModel):
    member_id: uuid.UUID
    name: str
    village_id: uuid.UUID
    village_name: str
    birth_date: date
    gender: str | None
    registration_status: str
    profile_version: int
    pin_status: PinStatusOut
    # [백엔드 추가] 261030 — FE 요청: 로그인이 전화번호+PIN(ACC-03)인데 관리자가 번호를
    # 확인할 방법이 없었다. 얼굴 등록 여부도 같이 노출.
    phone: str | None
    face_registered: bool


class AccountUnlockRequestOut(BaseModel):
    info_change_request_id: uuid.UUID
    member_id: uuid.UUID
    member_name: str
    village_name: str
    summary_text: str
    created_at: str


class AccountUnlockRequestsOut(BaseModel):
    items: list[AccountUnlockRequestOut]


class PinResetIn(BaseModel):
    new_pin: str = Field(pattern=r"^\d{4}$")


class PinResetOut(BaseModel):
    member_id: uuid.UUID
    unlocked: bool


# ── 회원 등록 (API-MBR-01, G3 최소 항목) ───────────────────
@router.post("", response_model=MemberRegisterOut, status_code=201, summary="API-MBR-01 회원 등록")
async def register_member(data: MemberRegisterIn,
                          idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
                          account: AdminAccount = Depends(require_roles("LOCAL_GOV")),
                          db: AsyncSession = Depends(get_session)):
    payload = data.model_dump(mode="json")
    replay = await _idempotency_replay(idempotency_key, payload)
    if replay is not None:
        return MemberRegisterOut(**replay)

    await _check_village_scope(db, account, data.village_id)

    village = await db.get(Village, data.village_id)
    if village is None:
        raise validation_failed([{"field": "village_id", "reason": "not_found"}])

    # 같은 마을·이름·생년월일 회원이 이미 있으면 — 보통은 중복 등록(같은 사람을 다시 등록)이지만,
    # 진짜 동명이인+생일까지 같은 두 사람일 수도 있어서 확정 거절은 아니다. 담당자가 한 번 더
    # 확인(confirmed=true)하면 등록을 진행한다. 실제로 구분 안 되는 상황(PIN까지 겹침)은
    # 아래 check_pin에서 그대로 막는다.
    existing = await find_name_birth_duplicate(db, data.village_id, data.birth_date, data.name)
    if existing and not data.confirmed:
        raise duplicate_member_error(existing.member_id)

    await check_pin(db, data.village_id, data.birth_date, data.pin)

    member = Member(member_id=uuid.uuid4(), village_id=data.village_id, name=encrypt_text(data.name),
                    birth_date=data.birth_date, gender=data.gender,
                    phone=encrypt_text(normalize_phone(data.phone)),
                    registration_status="REGISTERED", pin_hash=hash_secret(data.pin))
    db.add(member)
    await db.flush()
    write_audit(db, stage="SAVE", actor_type="ADMIN", result="SUCCESS",
                account_id=account.account_id, member_id=member.member_id,
                target_type="member", target_id=str(member.member_id))
    await db.commit()

    result = MemberRegisterOut(member_id=member.member_id, profile_version=member.profile_version,
                               registration_status=member.registration_status)
    await _idempotency_save(idempotency_key, payload, result.model_dump(mode="json"))
    return result


# ── 회원 목록 (API-MBR-02) ──────────────────────────────────
@router.get("", response_model=MembersOut, summary="API-MBR-02 회원 목록")
async def list_members(village_id: uuid.UUID | None = None, q: str | None = None,
                       registration_status: str | None = None,
                       limit: int = Query(default=20, ge=1, le=100), cursor: str | None = None,
                       account: AdminAccount = Depends(require_roles("LOCAL_GOV")),
                       db: AsyncSession = Depends(get_session)):
    villages = await accessible_villages(db, account)
    village_ids = {v.village_id for v in villages}
    if village_id is not None:
        if village_id not in village_ids:
            raise AppError("SCOPE_DENIED", 403, "담당 지역 밖 마을", "none", ["담당 지역이 아니에요."])
        village_ids = {village_id}

    # [백엔드 수정] 261019 — name이 암호화 저장으로 바뀌어 DB가 직접 정렬·검색(contains) 못 한다.
    # 범위 안 전체를 가져와(이미 cursor도 전체를 메모리에 올려 자르는 방식이었음) 앱에서
    # 복호화 후 검색·정렬한다. 담당 지역 단위라 회원 수가 많지 않아 성능 영향 없음.
    stmt = select(Member).where(Member.village_id.in_(village_ids or [uuid.uuid4()]))
    if registration_status:
        stmt = stmt.where(Member.registration_status == registration_status)
    rows = (await db.execute(stmt)).scalars().all()

    decrypted = [(m, decrypt_text(m.name)) for m in rows]
    if q:
        decrypted = [(m, nm) for m, nm in decrypted if q in nm]
    decrypted.sort(key=lambda pair: (pair[1], str(pair[0].member_id)))

    village_names = {v.village_id: v.village_name for v in villages}
    start = int(cursor) if cursor and cursor.isdigit() else 0
    page = decrypted[start:start + limit]
    items = [MemberListItemOut(
        member_id=m.member_id, name=nm, village_name=village_names.get(m.village_id, ""),
        birth_year=m.birth_date.year, registration_status=m.registration_status,
        locked=m.account_locked_at is not None) for m, nm in page]
    next_cursor = str(start + limit) if start + limit < len(decrypted) else None
    return MembersOut(items=items, next_cursor=next_cursor)


# ── 계정 잠금 해제 요청 목록 ─────────────────────────────────
# [백엔드 추가] 261030 — FE 요청: 비밀번호 15회 실패로 계정이 잠기면 account_unlock
# InfoChangeRequest가 자동 생성되는데, 이걸 보여줄 GET이 없어서 locked 회원 표시로만
# 대신하고 있었다. 담당 지역의 열린(RECEIVED·IN_REVIEW) 요청만 보여준다.
# ({member_id} 동적 라우트보다 먼저 등록해서 "account-unlock-requests"가 member_id로 안 읽히게 한다.
@router.get("/account-unlock-requests", response_model=AccountUnlockRequestsOut,
            summary="계정 잠금 해제 요청 목록")
async def list_account_unlock_requests(account: AdminAccount = Depends(require_roles("LOCAL_GOV")),
                                       db: AsyncSession = Depends(get_session)):
    villages = await accessible_villages(db, account)
    village_ids = {v.village_id for v in villages}
    village_names = {v.village_id: v.village_name for v in villages}

    rows = (await db.execute(
        select(InfoChangeRequest, Member).join(Member, Member.member_id == InfoChangeRequest.member_id)
        .where(InfoChangeRequest.request_type == "account_unlock",
               InfoChangeRequest.request_status.in_(["RECEIVED", "IN_REVIEW"]),
               Member.village_id.in_(village_ids or [uuid.uuid4()]))
        .order_by(InfoChangeRequest.created_at))).all()

    items = [AccountUnlockRequestOut(
        info_change_request_id=req.info_change_request_id, member_id=member.member_id,
        member_name=decrypt_text(member.name), village_name=village_names.get(member.village_id, ""),
        summary_text=req.summary_text, created_at=req.created_at.isoformat())
        for req, member in rows]
    return AccountUnlockRequestsOut(items=items)


# ── 회원 상세 (API-MBR-03, G3 최소) ─────────────────────────
@router.get("/{member_id}", response_model=MemberDetailOut, summary="API-MBR-03 회원 상세")
async def get_member(member_id: uuid.UUID,
                     account: AdminAccount = Depends(require_roles("LOCAL_GOV")),
                     db: AsyncSession = Depends(get_session)):
    member = await db.get(Member, member_id)
    if member is None:
        raise AppError("RESOURCE_NOT_FOUND", 404, "없는 회원", "retry", ["찾는 회원이 없어요."])
    await _check_village_scope(db, account, member.village_id)
    village = await db.get(Village, member.village_id)

    return MemberDetailOut(
        member_id=member.member_id, name=decrypt_text(member.name), village_id=member.village_id,
        village_name=village.village_name, birth_date=member.birth_date, gender=member.gender,
        registration_status=member.registration_status, profile_version=member.profile_version,
        pin_status=PinStatusOut(
            locked=member.account_locked_at is not None,
            pin_failed_total=member.pin_failed_total,
            account_locked_at=member.account_locked_at.isoformat() if member.account_locked_at else None),
        phone=decrypt_text(member.phone) if member.phone else None,
        face_registered=member.face_embedding is not None)


# ── 비밀번호 초기화·잠금 해제 (API-MBR-05) ──────────────────
@router.post("/{member_id}/pin-resets", response_model=PinResetOut,
             summary="API-MBR-05 비밀번호 초기화·잠금 해제")
async def reset_pin(member_id: uuid.UUID, data: PinResetIn,
                    account: AdminAccount = Depends(require_roles("LOCAL_GOV")),
                    db: AsyncSession = Depends(get_session)):
    member = await db.get(Member, member_id, with_for_update=True)
    if member is None:
        raise AppError("RESOURCE_NOT_FOUND", 404, "없는 회원", "retry", ["찾는 회원이 없어요."])
    await _check_village_scope(db, account, member.village_id)

    await check_pin(db, member.village_id, member.birth_date, data.new_pin,
                    exclude_member_id=member.member_id)

    member.pin_hash = hash_secret(data.new_pin)
    member.pin_failed_total = 0
    member.account_locked_at = None
    # 이 회원에 걸린 단말별 잠금도 같이 푼다 — 번호가 바뀌었으니 실패 횟수도 의미가 없다
    await db.execute(
        DeviceMemberLock.__table__.delete().where(DeviceMemberLock.member_id == member_id))

    # 계정 잠금 때 자동으로 만들어진 해제 요청이 열려 있으면 처리 완료로 남긴다
    open_req = (await db.execute(
        select(InfoChangeRequest).where(
            InfoChangeRequest.member_id == member_id,
            InfoChangeRequest.request_type == "account_unlock",
            InfoChangeRequest.request_status.in_(["RECEIVED", "IN_REVIEW"]),
        ))).scalars().all()
    for req in open_req:
        req.request_status = "RESOLVED"
        req.processed_by_account_id = account.account_id

    write_audit(db, stage="SAVE", actor_type="ADMIN", result="SUCCESS",
                account_id=account.account_id, member_id=member_id,
                target_type="member", target_id=str(member_id))
    await db.commit()
    return PinResetOut(member_id=member_id, unlocked=True)
