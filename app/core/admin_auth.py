"""관리자 인증·권한 (명세서 v15 API-ACC-01·02·05, 1.3 역할별 호출 범위).

역할: LOCAL_GOV(지자체 담당자) · VILLAGE_HEAD(이장님) · MART_STAFF(마트 담당자)
· EQUIPMENT_STAFF(농기계 담당자) · DEVELOPER(제작자, 전체 권한).
로그인하면 관리자 토큰(Authorization: Bearer)을 받고, 토큰은 Redis 에 저장한다(만료되면 ADMIN_TOKEN_EXPIRED).
"""
import secrets
import uuid
from datetime import datetime, timedelta, timezone

from fastapi import Depends, Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import SessionLocal, get_session
from app.core.errors import account_disabled, admin_token_expired, permission_denied
from app.core.kiosk import authorization_scheme, parse_bearer
from app.core.redis_client import redis_client
from app.models.mvp import AccountVillage, AdminAccount, AuditLog, Village

ROLE_LABELS = {"LOCAL_GOV": "지자체 담당자", "VILLAGE_HEAD": "이장님", "MART_STAFF": "마트 담당자",
              "EQUIPMENT_STAFF": "농기계 담당자",  # [백엔드 추가] 261012
              "DEVELOPER": "제작자"}  # [백엔드 추가] 261102

# 관리자 토큰 유효 시간(분). 명세에 값이 없어 임시로 60분 (팀 결정 후 설정값으로 옮긴다).
ADMIN_TOKEN_MINUTES = 60

# 명세 1.3 역할별 호출 범위에서 뽑은 메뉴·동작. 화면은 이 목록으로 메뉴를 그리지만, 실제 권한 검사는 각 API 가 다시 한다.
ROLE_MENUS = {
    "LOCAL_GOV": ["members", "info_change_requests", "notices", "programs",
                  "member_feedbacks", "notifications", "audit_logs"],
    "VILLAGE_HEAD": ["notices", "help_schedule", "member_feedbacks", "market_dashboard",
                     "notifications"],
    "MART_STAFF": ["market_dashboard", "notifications"],
    "EQUIPMENT_STAFF": ["equipment_dashboard", "notifications"],  # [백엔드 추가] 261012
}
ROLE_ACTIONS = {
    "LOCAL_GOV": ["member_register", "member_read", "member_update", "info_change_process",
                  "consent_withdraw_process", "program_manage", "notice_write", "notice_review",
                  "notice_publish", "notice_stop", "feedback_handle_forwarded",
                  "notification_read_region", "audit_log_read"],
    "VILLAGE_HEAD": ["notice_review", "help_read", "feedback_read", "feedback_handle",
                     "market_read", "notification_read_village"],
    "MART_STAFF": ["market_visit_manage", "market_reply", "market_receipt",
                   "notification_read_market"],
    # [백엔드 추가] 261012
    "EQUIPMENT_STAFF": ["equipment_request_read", "equipment_reply"],
}

# [백엔드 추가] 261102 — FE 요청: 제작자(DEVELOPER). 팀 결정(10/23) — 모든 기능·모든 데이터를 본다.
# 메뉴·동작은 다른 역할을 모두 합치고, 계정·권한 관리(accounts)를 더한다.
DEVELOPER = "DEVELOPER"
ROLE_MENUS[DEVELOPER] = list(dict.fromkeys(
    [m for menus in ROLE_MENUS.values() for m in menus] + ["accounts"]))
ROLE_ACTIONS[DEVELOPER] = list(dict.fromkeys(
    [a for actions in ROLE_ACTIONS.values() for a in actions] + ["account_manage", "role_grant"]))


def _token_key(token: str) -> str:
    return f"admin_token:{token}"


async def accessible_villages(db: AsyncSession, account: AdminAccount) -> list[Village]:
    """이 계정이 볼 수 있는 마을. 지자체 담당자는 담당 지역(region_code)에 속한 마을,
    이장님·마트 담당자는 ACCOUNT_VILLAGE 에 부여된 마을. 전체 마을은 주지 않는다
    (제작자만 예외 — 전체 마을)."""
    if account.role == DEVELOPER:  # [백엔드 추가] 261102
        stmt = select(Village)
    elif account.role == "LOCAL_GOV":
        if not account.region_code:
            return []
        stmt = select(Village).where(
            (Village.sigungu_code == account.region_code) |
            (Village.eupmyeon_code == account.region_code))
    else:
        stmt = (select(Village).join(AccountVillage, AccountVillage.village_id == Village.village_id)
                .where(AccountVillage.account_id == account.account_id))
    return list((await db.execute(stmt)).scalars().all())


async def scope_of(db: AsyncSession, account: AdminAccount) -> dict:
    villages = await accessible_villages(db, account)
    return {
        "region_codes": [account.region_code] if account.region_code else [],
        "village_ids": [str(v.village_id) for v in villages],
        "mart_id": account.mart_id,
        "equipment_site_id": account.equipment_site_id,  # [백엔드 추가] 261012
    }


# [백엔드 추가] 261102 — 권한을 바꾸거나 사용 중지한 계정의 토큰을 지우려고, 계정별로 발급한 토큰을 모아 둔다.
def _account_tokens_key(account_id) -> str:
    return f"admin_tokens_of:{account_id}"


async def issue_admin_token(account: AdminAccount) -> tuple[str, datetime]:
    token = secrets.token_urlsafe(32)
    ttl = ADMIN_TOKEN_MINUTES * 60
    await redis_client.set(_token_key(token), str(account.account_id), ex=ttl)
    # [백엔드 추가] 261102 — 계정별 토큰 목록 (갱신으로 토큰이 늘어날 수 있어 목록은 하루 보관)
    await redis_client.sadd(_account_tokens_key(account.account_id), token)
    await redis_client.expire(_account_tokens_key(account.account_id), 24 * 60 * 60)
    return token, datetime.now(timezone.utc) + timedelta(seconds=ttl)


# [백엔드 추가] 261102 — 권한 관리 화면: 권한이 바뀌거나 사용 중지되면 그 사람은 다시 로그인해야 한다.
async def revoke_admin_tokens(account_id) -> None:
    key = _account_tokens_key(account_id)
    tokens = await redis_client.smembers(key)
    if tokens:
        await redis_client.delete(*[_token_key(t) for t in tokens])
    await redis_client.delete(key)


# [백엔드 추가] 261030 — FE 요청: 토큰 만료(60분)되면 바로 로그인 화면으로 돌아가는 것만
# 있고 갱신 API가 없었다. 토큰 값은 그대로 두고 Redis TTL만 다시 60분으로 늘린다
# (만료 전에만 호출 가능 — 이미 만료됐으면 require_admin에서 먼저 401로 막힌다).
async def refresh_admin_token(token: str, account_id=None) -> datetime:
    ttl = ADMIN_TOKEN_MINUTES * 60
    await redis_client.expire(_token_key(token), ttl)
    if account_id is not None:  # [백엔드 추가] 261102 — 계정별 토큰 목록도 같이 연장
        await redis_client.sadd(_account_tokens_key(account_id), token)
        await redis_client.expire(_account_tokens_key(account_id), 24 * 60 * 60)
    return datetime.now(timezone.utc) + timedelta(seconds=ttl)


# [백엔드 추가] 261102 — 팀 결정: 제작자는 모든 마을·마트 데이터를 보므로 조회·변경을 모두 감사 로그에 남긴다
# (프론트 권한 관리 화면 안내문 "제작자의 조회·변경은 모두 감사 기록에 남아요").
# 조회 API는 커밋하지 않는 경우가 많아 API 트랜잭션과 따로 새 세션으로 바로 저장한다.
# 저장 동작은 API가 남기는 SAVE 로그와 별개로, 어떤 주소를 불렀는지가 ACCESS 로 한 줄 더 남는다.
async def _write_developer_access(account: AdminAccount, request: Request) -> None:
    path = request.url.path
    if request.url.query:
        path += "?" + request.url.query
    async with SessionLocal() as s:
        s.add(AuditLog(audit_log_id=uuid.uuid4(), stage="ACCESS", actor_type="ADMIN", result="SUCCESS",
                       account_id=account.account_id, role_snapshot=account.role,
                       target_type="admin_api", target_id=request.url.path[:100],
                       detail=f"{request.method} {path}"))
        await s.commit()


async def require_admin(
    request: Request,
    authorization: str | None = Depends(authorization_scheme),
    db: AsyncSession = Depends(get_session),
) -> AdminAccount:
    """관리자 토큰으로 계정을 찾는다. 토큰이 없거나 만료면 401, 폐기된 계정이면 403."""
    token = parse_bearer(authorization)
    account_id = await redis_client.get(_token_key(token)) if token else None
    if not account_id:
        raise admin_token_expired()
    account = await db.get(AdminAccount, uuid.UUID(account_id))
    if account is None or not account.is_active:
        raise account_disabled()
    if account.role == DEVELOPER:  # [백엔드 추가] 261102
        await _write_developer_access(account, request)
    return account


def require_roles(*roles: str):
    """지정한 역할만 통과시키는 의존성 (아니면 PERMISSION_DENIED). 제작자는 항상 통과한다."""
    async def dependency(account: AdminAccount = Depends(require_admin)) -> AdminAccount:
        # [백엔드 수정] 261102 — 제작자(DEVELOPER)는 모든 관리자 API를 쓴다
        if account.role not in roles and account.role != DEVELOPER:
            raise permission_denied()
        return account
    return dependency
