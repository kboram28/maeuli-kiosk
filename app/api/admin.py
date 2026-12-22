# ============================================================
# 관리자 API — 명세서 v15
#   POST /api/admin/auth/sessions   관리자 로그인          API-ACC-01
#   GET  /api/admin/me/permissions  허용 메뉴·동작 조회     API-ACC-02
#   GET  /api/admin/villages        담당 마을 목록          API-ACC-05
#   GET  /api/admin/audit-logs      감사 로그 조회(신규)     API-LOG-01
# 역할 3종: LOCAL_GOV(지자체 담당자) · VILLAGE_HEAD(이장님) · MART_STAFF(마트 담당자)
# ============================================================
import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.admin_auth import (
    ROLE_ACTIONS,
    ROLE_LABELS,
    ROLE_MENUS,
    accessible_villages,
    issue_admin_token,
    refresh_admin_token,
    require_admin,
    require_roles,
    scope_of,
)
from app.core.audit import write_audit
from app.core.db import get_session
from app.core.errors import AppError, account_disabled, validation_failed
from app.core.kiosk import authorization_scheme, parse_bearer
from app.core.redis_client import redis_client
from app.core.security import verify_secret
from app.models.mvp import AdminAccount, AuditLog

router = APIRouter(prefix="/admin", tags=["admin"])

# [백엔드 추가] 261222 — 보안 점검 A: 관리자 로그인에 실패 횟수 제한이 없어 비밀번호를 무한히 대입할 수 있었다.
# 같은 아이디로 15분 안에 5번 틀리면 15분 동안 그 아이디의 로그인을 막는다(비밀번호가 맞아도 막는다).
# 없는 아이디도 똑같이 센다 — 응답 차이로 아이디가 있는지 알아낼 수 없게.
ADMIN_LOGIN_MAX_FAILS = 5
ADMIN_LOGIN_FAIL_WINDOW_SEC = 15 * 60
ADMIN_LOGIN_LOCK_SEC = 15 * 60


def _login_fail_key(login_id: str) -> str:
    return f"admin_login_fail:{login_id.strip().lower()}"


def _login_lock_key(login_id: str) -> str:
    return f"admin_login_lock:{login_id.strip().lower()}"


def _login_locked_error(retry_after_sec: int) -> AppError:
    minutes = max(1, -(-retry_after_sec // 60))
    return AppError("ADMIN_LOGIN_LOCKED", 429, "로그인 실패가 많아 잠시 잠김", "retry",
                    [f"로그인을 여러 번 실패했어요. {minutes}분 뒤에 다시 시도해 주세요."],
                    details={"retry_after_sec": retry_after_sec})


async def _record_login_failure(login_id: str) -> None:
    key = _login_fail_key(login_id)
    n = await redis_client.incr(key)
    if n == 1:
        await redis_client.expire(key, ADMIN_LOGIN_FAIL_WINDOW_SEC)
    if n >= ADMIN_LOGIN_MAX_FAILS:
        await redis_client.set(_login_lock_key(login_id), "1", ex=ADMIN_LOGIN_LOCK_SEC)
        await redis_client.delete(key)


class AdminLoginIn(BaseModel):
    login_id: str | None = None
    password: str | None = None


class ScopeOut(BaseModel):
    region_codes: list[str]
    village_ids: list[str]
    mart_id: str | None
    equipment_site_id: str | None = None  # [백엔드 추가] 261012


class AdminLoginOut(BaseModel):
    admin_token: str
    expires_at: datetime
    role: str
    scope: ScopeOut
    display_name: str


class AdminRefreshOut(BaseModel):
    admin_token: str
    expires_at: datetime


class RoleOut(BaseModel):
    code: str
    label: str


class PermissionsOut(BaseModel):
    role: RoleOut
    scope: ScopeOut
    menus: list[str]
    actions: list[str]


class VillageOut(BaseModel):
    village_id: str
    village_name: str
    sigungu_code: str
    eupmyeon_code: str
    is_virtual: bool


class VillagesOut(BaseModel):
    items: list[VillageOut]


# [백엔드 추가] 261027 — 프론트 요청(FE→BE 7-3 Q5): PM이 openapi를 보고 화면을 그리므로
# 400·401·403 오류 응답 예시를 넣어 준다.
_LOGIN_RESPONSES = {
    400: {"description": "아이디·비밀번호 칸 누락", "content": {"application/json": {"example": {
        "error_code": "VALIDATION_FAILED", "message": "아이디·비밀번호 누락", "next_action": "reprompt",
        "user_sentences": ["입력한 내용을 다시 확인해 주세요."],
        "field_errors": [{"field": "login_id", "reason": "missing"}]}}}},
    401: {"description": "아이디·비밀번호 불일치", "content": {"application/json": {"example": {
        "error_code": "ADMIN_AUTH_FAILED", "message": "관리자 아이디·비밀번호 불일치", "next_action": "reprompt",
        "user_sentences": ["아이디나 비밀번호가 맞지 않아요."]}}}},
    403: {"description": "폐기되었거나 권한이 회수된 계정", "content": {"application/json": {"example": {
        "error_code": "ACCOUNT_DISABLED", "message": "폐기되었거나 권한이 회수된 계정", "next_action": "none"}}}},
    # [백엔드 추가] 261222 — 보안 점검 A: 같은 아이디로 15분 안에 5번 틀리면 15분 잠금
    429: {"description": "로그인 실패가 많아 잠시 잠김", "content": {"application/json": {"example": {
        "error_code": "ADMIN_LOGIN_LOCKED", "message": "로그인 실패가 많아 잠시 잠김", "next_action": "retry",
        "user_sentences": ["로그인을 여러 번 실패했어요. 15분 뒤에 다시 시도해 주세요."],
        "details": {"retry_after_sec": 900}}}}},
}


@router.post("/auth/sessions", response_model=AdminLoginOut, summary="API-ACC-01 관리자 로그인",
             responses=_LOGIN_RESPONSES)
async def admin_login(body: AdminLoginIn, db: AsyncSession = Depends(get_session)):
    errors = [{"field": f, "reason": "missing"} for f in ("login_id", "password")
              if not getattr(body, f)]
    if errors:
        raise validation_failed(errors, "아이디·비밀번호 누락")

    account = (await db.execute(
        select(AdminAccount).where(AdminAccount.login_id == body.login_id))).scalar_one_or_none()

    # [백엔드 추가] 261222 — 보안 점검 A: 잠긴 아이디는 비밀번호를 확인하지 않고 막는다
    lock_ttl = await redis_client.ttl(_login_lock_key(body.login_id))
    if lock_ttl and lock_ttl > 0:
        write_audit(db, stage="DENIED", actor_type="ADMIN", result="FAILURE",
                    account_id=account.account_id if account else None,
                    target_type="admin_account", error_code="ADMIN_LOGIN_LOCKED")
        await db.commit()
        raise _login_locked_error(lock_ttl)

    if account is None or not verify_secret(body.password, account.password_hash):
        await _record_login_failure(body.login_id)  # [백엔드 추가] 261222 — 보안 점검 A
        write_audit(db, stage="DENIED", actor_type="ADMIN", result="FAILURE",
                    account_id=account.account_id if account else None,
                    target_type="admin_account", error_code="ADMIN_AUTH_FAILED")
        await db.commit()
        raise AppError("ADMIN_AUTH_FAILED", 401, "관리자 아이디·비밀번호 불일치", "reprompt",
                       ["아이디나 비밀번호가 맞지 않아요."])
    if not account.is_active:
        raise account_disabled()
    await redis_client.delete(_login_fail_key(body.login_id))  # [백엔드 추가] 261222 — 성공하면 실패 횟수 초기화

    token, expires_at = await issue_admin_token(account)
    scope = await scope_of(db, account)
    write_audit(db, stage="SAVE", actor_type="ADMIN", result="SUCCESS",
                account_id=account.account_id, target_type="admin_account",
                target_id=str(account.account_id))
    await db.commit()
    return AdminLoginOut(admin_token=token, expires_at=expires_at, role=account.role,
                         scope=ScopeOut(**scope),
                         display_name=account.display_name or account.login_id)


# [백엔드 추가] 261030 — FE 요청: 관리자 토큰 60분 만료 전에 연장할 수 있는 갱신 API.
@router.post("/auth/sessions/refresh", response_model=AdminRefreshOut, summary="관리자 토큰 갱신")
async def refresh_admin_session(authorization: str | None = Depends(authorization_scheme),
                                account: AdminAccount = Depends(require_admin)):
    token = parse_bearer(authorization)
    expires_at = await refresh_admin_token(token, account.account_id)  # [백엔드 수정] 261102
    return AdminRefreshOut(admin_token=token, expires_at=expires_at)


@router.get("/me/permissions", response_model=PermissionsOut,
            summary="API-ACC-02 허용 메뉴·동작 조회")
async def my_permissions(account: AdminAccount = Depends(require_admin),
                         db: AsyncSession = Depends(get_session)):
    return PermissionsOut(
        role=RoleOut(code=account.role, label=ROLE_LABELS.get(account.role, account.role)),
        scope=ScopeOut(**await scope_of(db, account)),
        menus=ROLE_MENUS.get(account.role, []),
        actions=ROLE_ACTIONS.get(account.role, []))


@router.get("/villages", response_model=VillagesOut, summary="API-ACC-05 담당 마을 목록")
async def admin_villages(keyword: str | None = Query(default=None, description="마을 이름 일부"),
                         include_virtual: bool = Query(default=True, description="가상 마을 포함 여부"),
                         account: AdminAccount = Depends(require_admin),
                         db: AsyncSession = Depends(get_session)):
    villages = await accessible_villages(db, account)
    if keyword:
        villages = [v for v in villages if keyword in v.village_name]
    if not include_virtual:
        villages = [v for v in villages if not v.is_virtual]
    villages.sort(key=lambda v: v.village_name)   # 가나다순. 담당 마을이 없으면 빈 목록
    return VillagesOut(items=[VillageOut(
        village_id=str(v.village_id), village_name=v.village_name,
        sigungu_code=v.sigungu_code, eupmyeon_code=v.eupmyeon_code,
        is_virtual=v.is_virtual) for v in villages])


# ── 감사 로그 조회 [백엔드 추가] 261102 — AI-T-015 시험 중 DB를 직접 조회해야 했던 불편을 줄이려고
# 추가. 명세의 API-LOG-01에 해당하지만 지금까지 조회용 API가 없었다. audit_log는 마을 단위
# 자원이 아니라서(관리자 행위·시스템 정리 작업 등도 섞여 있음) 담당 마을로 거르지 않고,
# 대신 가장 넓은 권한(LOCAL_GOV)만 볼 수 있게 막는다 — 이장님·마트 담당자는 자기 쪽 일만
# 보면 되는 화면(API-HLP-13 등)이 따로 있어 이 전체 로그가 필요 없다.
class AuditLogItemOut(BaseModel):
    audit_log_id: str
    occurred_at: datetime
    stage: str
    actor_type: str
    result: str
    error_code: str | None
    target_type: str | None
    target_id: str | None
    member_id: str | None
    account_id: str | None
    session_id: str | None
    detail: str | None


class AuditLogsOut(BaseModel):
    items: list[AuditLogItemOut]
    next_cursor: str | None


@router.get("/audit-logs", response_model=AuditLogsOut, summary="API-LOG-01 감사 로그 조회")
async def list_audit_logs(
    target_type: str | None = Query(default=None),
    target_id: str | None = Query(default=None),
    member_id: str | None = Query(default=None),
    account_id: str | None = Query(default=None),
    actor_type: str | None = Query(default=None, description="MEMBER | ADMIN | SYSTEM"),
    result: str | None = Query(default=None, description="SUCCESS | FAILURE"),
    from_: datetime | None = Query(default=None, alias="from"),
    to: datetime | None = Query(default=None),
    limit: int = Query(default=20, ge=1, le=100),
    cursor: str | None = None,
    account: AdminAccount = Depends(require_roles("LOCAL_GOV")),
    db: AsyncSession = Depends(get_session),
):
    stmt = select(AuditLog).order_by(AuditLog.occurred_at.desc(), AuditLog.audit_log_id.desc())
    if target_type:
        stmt = stmt.where(AuditLog.target_type == target_type)
    if target_id:
        stmt = stmt.where(AuditLog.target_id == target_id)
    if member_id:
        stmt = stmt.where(AuditLog.member_id == uuid.UUID(member_id))
    if account_id:
        stmt = stmt.where(AuditLog.account_id == uuid.UUID(account_id))
    if actor_type:
        stmt = stmt.where(AuditLog.actor_type == actor_type)
    if result:
        stmt = stmt.where(AuditLog.result == result)
    if from_:
        stmt = stmt.where(AuditLog.occurred_at >= from_)
    if to:
        stmt = stmt.where(AuditLog.occurred_at <= to)

    start = int(cursor) if cursor and cursor.isdigit() else 0
    rows = (await db.execute(stmt.offset(start).limit(limit + 1))).scalars().all()
    page, has_more = rows[:limit], len(rows) > limit

    items = [AuditLogItemOut(
        audit_log_id=str(r.audit_log_id), occurred_at=r.occurred_at, stage=r.stage,
        actor_type=r.actor_type, result=r.result, error_code=r.error_code,
        target_type=r.target_type, target_id=r.target_id,
        member_id=str(r.member_id) if r.member_id else None,
        account_id=str(r.account_id) if r.account_id else None,
        session_id=str(r.session_id) if r.session_id else None,
        detail=r.detail) for r in page]
    return AuditLogsOut(items=items, next_cursor=str(start + limit) if has_more else None)
