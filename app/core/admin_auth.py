"""관리자 인증·권한 (명세서 v15 API-ACC-01·02·05, 1.3 역할별 호출 범위).

역할 3종: LOCAL_GOV(지자체 담당자) · VILLAGE_HEAD(이장님) · MART_STAFF(마트 담당자).
로그인하면 관리자 토큰(Authorization: Bearer)을 받고, 토큰은 Redis 에 저장한다(만료되면 ADMIN_TOKEN_EXPIRED).
"""
import secrets
import uuid
from datetime import datetime, timedelta, timezone

from fastapi import Depends
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_session
from app.core.errors import account_disabled, admin_token_expired, permission_denied
from app.core.kiosk import authorization_scheme, parse_bearer
from app.core.redis_client import redis_client
from app.models.mvp import AccountVillage, AdminAccount, Village

ROLE_LABELS = {"LOCAL_GOV": "지자체 담당자", "VILLAGE_HEAD": "이장님", "MART_STAFF": "마트 담당자",
              "EQUIPMENT_STAFF": "농기계 담당자"}  # [백엔드 추가] 261012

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


def _token_key(token: str) -> str:
    return f"admin_token:{token}"


async def accessible_villages(db: AsyncSession, account: AdminAccount) -> list[Village]:
    """이 계정이 볼 수 있는 마을. 지자체 담당자는 담당 지역(region_code)에 속한 마을,
    이장님·마트 담당자는 ACCOUNT_VILLAGE 에 부여된 마을. 전체 마을은 주지 않는다."""
    if account.role == "LOCAL_GOV":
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


async def issue_admin_token(account: AdminAccount) -> tuple[str, datetime]:
    token = secrets.token_urlsafe(32)
    ttl = ADMIN_TOKEN_MINUTES * 60
    await redis_client.set(_token_key(token), str(account.account_id), ex=ttl)
    return token, datetime.now(timezone.utc) + timedelta(seconds=ttl)


# [백엔드 추가] 261030 — FE 요청: 토큰 만료(60분)되면 바로 로그인 화면으로 돌아가는 것만
# 있고 갱신 API가 없었다. 토큰 값은 그대로 두고 Redis TTL만 다시 60분으로 늘린다
# (만료 전에만 호출 가능 — 이미 만료됐으면 require_admin에서 먼저 401로 막힌다).
async def refresh_admin_token(token: str) -> datetime:
    ttl = ADMIN_TOKEN_MINUTES * 60
    await redis_client.expire(_token_key(token), ttl)
    return datetime.now(timezone.utc) + timedelta(seconds=ttl)


async def require_admin(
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
    return account


def require_roles(*roles: str):
    """지정한 역할만 통과시키는 의존성 (아니면 PERMISSION_DENIED)."""
    async def dependency(account: AdminAccount = Depends(require_admin)) -> AdminAccount:
        if account.role not in roles:
            raise permission_denied()
        return account
    return dependency
