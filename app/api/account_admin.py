# ============================================================
# 계정·권한 관리 (제작자 전용) — 프론트 권한 관리 화면(Figma ADM-13·14·15)
#   GET   /api/admin/accounts                관리자 계정 목록
#   POST  /api/admin/accounts                계정 만들기 + 권한 부여
#   PATCH /api/admin/accounts/{account_id}   역할·담당 범위·표시 이름 바꾸기, 사용 중지/다시 사용
#
# [백엔드 추가] 261102 — FE 요청: 팀 결정(10/23) "관리 쪽에서 사람에게 권한을 부여한다".
# 지금까지 관리자 계정은 scripts/seed_admin.py 로만 만들 수 있었다.
# 역할마다 꼭 필요한 담당 범위(프론트 adminFormat.js ROLE_SCOPE_FIELD와 같은 규칙):
#   DEVELOPER 없음(전체) · LOCAL_GOV region_code · VILLAGE_HEAD village_ids
#   MART_STAFF mart_id · EQUIPMENT_STAFF equipment_site_id
# 권한을 바꾸거나 사용 중지하면 그 계정의 토큰을 지워 다시 로그인하게 한다.
# ============================================================
import uuid
from datetime import datetime

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.admin_auth import DEVELOPER, ROLE_LABELS, require_roles, revoke_admin_tokens
from app.core.audit import write_audit
from app.core.db import get_session
from app.core.errors import AppError, validation_failed
from app.core.security import hash_secret
from app.models.mvp import AccountVillage, AdminAccount, Village

router = APIRouter(prefix="/admin/accounts", tags=["admin"])

# 역할 → 꼭 넣어야 하는 담당 범위 칸 (None = 범위 없음)
ROLE_SCOPE_FIELD = {
    DEVELOPER: None,
    "LOCAL_GOV": "region_code",
    "VILLAGE_HEAD": "village_ids",
    "MART_STAFF": "mart_id",
    "EQUIPMENT_STAFF": "equipment_site_id",
}


class AccountOut(BaseModel):
    account_id: str
    login_id: str
    display_name: str | None
    role: str
    role_label: str
    region_code: str | None
    village_ids: list[str]
    mart_id: str | None
    equipment_site_id: str | None
    is_active: bool
    created_at: datetime


class AccountsOut(BaseModel):
    items: list[AccountOut]


class AccountCreateIn(BaseModel):
    login_id: str | None = None
    password: str | None = None
    role: str | None = None
    display_name: str | None = None
    region_code: str | None = None
    village_ids: list[str] = []
    mart_id: str | None = None
    equipment_site_id: str | None = None


class AccountUpdateIn(BaseModel):
    """보낸 칸만 바꾼다. 역할을 바꿀 때는 담당 범위도 같이 보낸다(프론트는 늘 같이 보낸다)."""
    role: str | None = None
    display_name: str | None = None
    region_code: str | None = None
    village_ids: list[str] | None = None
    mart_id: str | None = None
    equipment_site_id: str | None = None
    is_active: bool | None = None


class AccountIdOut(BaseModel):
    account_id: str


def _not_found() -> AppError:
    return AppError("RESOURCE_NOT_FOUND", 404, "계정을 찾을 수 없음", "retry", ["찾는 계정이 없어요."])


async def _village_ids_of(db: AsyncSession, account_ids: list[uuid.UUID]) -> dict[uuid.UUID, list[str]]:
    rows = (await db.execute(select(AccountVillage).where(
        AccountVillage.account_id.in_(account_ids or [uuid.uuid4()])))).scalars().all()
    out: dict[uuid.UUID, list[str]] = {}
    for r in rows:
        out.setdefault(r.account_id, []).append(str(r.village_id))
    return out


def _account_out(a: AdminAccount, village_ids: list[str]) -> AccountOut:
    return AccountOut(account_id=str(a.account_id), login_id=a.login_id, display_name=a.display_name,
                      role=a.role, role_label=ROLE_LABELS.get(a.role, a.role),
                      region_code=a.region_code, village_ids=village_ids, mart_id=a.mart_id,
                      equipment_site_id=a.equipment_site_id, is_active=a.is_active,
                      created_at=a.created_at)


async def _parse_village_ids(db: AsyncSession, raw: list[str]) -> list[uuid.UUID]:
    """있는 마을인지 확인한다. 없는 마을이 섞이면 VALIDATION_FAILED."""
    try:
        ids = list(dict.fromkeys(uuid.UUID(v) for v in raw))
    except ValueError:
        raise validation_failed([{"field": "village_ids", "reason": "invalid"}], "없는 마을")
    found = set((await db.execute(select(Village.village_id).where(
        Village.village_id.in_(ids or [uuid.uuid4()])))).scalars().all())
    if len(found) != len(ids):
        raise validation_failed([{"field": "village_ids", "reason": "invalid"}], "없는 마을")
    return ids


def _check_role_scope(role: str, region_code, village_ids: list, mart_id, equipment_site_id) -> None:
    if role not in ROLE_SCOPE_FIELD:
        raise validation_failed([{"field": "role", "reason": "invalid"}], "없는 역할")
    field = ROLE_SCOPE_FIELD[role]
    values = {"region_code": region_code, "village_ids": village_ids,
              "mart_id": mart_id, "equipment_site_id": equipment_site_id}
    if field and not values[field]:
        raise validation_failed([{"field": field, "reason": "missing"}], "담당 범위 누락")


async def _apply_scope(db: AsyncSession, acc: AdminAccount, role: str, region_code,
                       village_ids: list[uuid.UUID], mart_id, equipment_site_id) -> None:
    """역할에 맞는 담당 범위만 남기고 나머지는 비운다 (예전 역할의 범위가 남지 않게).
    마트 담당자는 거래 마을(ACCOUNT_VILLAGE)도 가질 수 있어 보낸 마을을 그대로 둔다."""
    field = ROLE_SCOPE_FIELD[role]
    acc.role = role
    acc.region_code = (region_code or None) if field == "region_code" else None
    acc.mart_id = (mart_id or None) if field == "mart_id" else None
    acc.equipment_site_id = (equipment_site_id or None) if field == "equipment_site_id" else None
    keep_villages = village_ids if role in ("VILLAGE_HEAD", "MART_STAFF") else []
    await db.execute(delete(AccountVillage).where(AccountVillage.account_id == acc.account_id))
    for vid in keep_villages:
        db.add(AccountVillage(account_id=acc.account_id, village_id=vid))


@router.get("", response_model=AccountsOut, summary="관리자 계정 목록 (제작자)")
async def list_accounts(account: AdminAccount = Depends(require_roles(DEVELOPER)),
                        db: AsyncSession = Depends(get_session)):
    rows = (await db.execute(select(AdminAccount).order_by(AdminAccount.created_at))).scalars().all()
    villages = await _village_ids_of(db, [a.account_id for a in rows])
    return AccountsOut(items=[_account_out(a, villages.get(a.account_id, [])) for a in rows])


@router.post("", response_model=AccountIdOut, status_code=201, summary="계정 만들기 + 권한 부여 (제작자)")
async def create_account(body: AccountCreateIn,
                         account: AdminAccount = Depends(require_roles(DEVELOPER)),
                         db: AsyncSession = Depends(get_session)):
    errors = [{"field": f, "reason": "missing"} for f in ("login_id", "password", "role")
              if not (getattr(body, f) or "").strip()]
    if errors:
        raise validation_failed(errors, "아이디·비밀번호·역할 누락")
    login_id = body.login_id.strip()
    _check_role_scope(body.role, body.region_code, body.village_ids, body.mart_id, body.equipment_site_id)
    village_ids = await _parse_village_ids(db, body.village_ids)

    taken = (await db.execute(select(AdminAccount).where(AdminAccount.login_id == login_id))).scalar_one_or_none()
    if taken is not None:
        raise AppError("LOGIN_ID_TAKEN", 409, "이미 쓰는 아이디", "reprompt", ["이미 쓰는 아이디예요."])

    acc = AdminAccount(account_id=uuid.uuid4(), login_id=login_id, password_hash=hash_secret(body.password),
                       role=body.role, display_name=(body.display_name or "").strip() or None, is_active=True)
    db.add(acc)
    await db.flush()
    await _apply_scope(db, acc, body.role, body.region_code, village_ids, body.mart_id, body.equipment_site_id)
    write_audit(db, stage="SAVE", actor_type="ADMIN", result="SUCCESS", account_id=account.account_id,
                target_type="admin_account", target_id=str(acc.account_id), detail=f"create role={body.role}")
    await db.commit()
    return AccountIdOut(account_id=str(acc.account_id))


@router.patch("/{account_id}", response_model=AccountIdOut, summary="권한 바꾸기 · 사용 중지/다시 사용 (제작자)")
async def update_account(account_id: str, body: AccountUpdateIn,
                         account: AdminAccount = Depends(require_roles(DEVELOPER)),
                         db: AsyncSession = Depends(get_session)):
    try:
        acc = await db.get(AdminAccount, uuid.UUID(account_id))
    except ValueError:
        acc = None
    if acc is None:
        raise _not_found()
    sent = body.model_fields_set

    # 내 계정의 제작자 권한을 스스로 내리거나 사용 중지하면 제작자가 아무도 없게 될 수 있어 막는다
    if acc.account_id == account.account_id and (
            ("role" in sent and body.role != DEVELOPER) or ("is_active" in sent and body.is_active is False)):
        raise AppError("SELF_LOCKOUT", 409, "내 계정의 제작자 권한은 직접 바꿀 수 없음", "none",
                       ["내 계정의 제작자 권한은 직접 바꿀 수 없어요."])

    changes = []
    if "display_name" in sent:
        acc.display_name = (body.display_name or "").strip() or None
        changes.append("display_name")

    revoke = False
    scope_fields = {"role", "region_code", "village_ids", "mart_id", "equipment_site_id"}
    if sent & scope_fields:
        current_villages = (await _village_ids_of(db, [acc.account_id])).get(acc.account_id, [])
        role = body.role if "role" in sent else acc.role
        region_code = body.region_code if "region_code" in sent else acc.region_code
        raw_villages = (body.village_ids or []) if "village_ids" in sent else current_villages
        mart_id = body.mart_id if "mart_id" in sent else acc.mart_id
        equipment_site_id = body.equipment_site_id if "equipment_site_id" in sent else acc.equipment_site_id
        _check_role_scope(role, region_code, raw_villages, mart_id, equipment_site_id)
        village_ids = await _parse_village_ids(db, raw_villages)
        await _apply_scope(db, acc, role, region_code, village_ids, mart_id, equipment_site_id)
        changes.append(f"role={role}")
        revoke = True

    if "is_active" in sent and body.is_active is not None and body.is_active != acc.is_active:
        acc.is_active = body.is_active
        changes.append(f"is_active={body.is_active}")
        revoke = True

    write_audit(db, stage="SAVE", actor_type="ADMIN", result="SUCCESS", account_id=account.account_id,
                target_type="admin_account", target_id=str(acc.account_id),
                detail="update " + ", ".join(changes) if changes else "update (no change)")
    await db.commit()
    if revoke:
        await revoke_admin_tokens(acc.account_id)
    return AccountIdOut(account_id=str(acc.account_id))
