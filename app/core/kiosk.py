"""키오스크 공통: 단말 인증 (명세서 v14 1장).

X-Kiosk-Key로 단말을 확인하고, 그 단말의 마을을 정합니다.
키가 없거나 폐기된 키 → 401 DEVICE_UNAUTHORIZED
"""
import secrets
import uuid

from fastapi import Depends, Header
from fastapi.security import APIKeyHeader

x_kiosk_key_scheme = APIKeyHeader(
    name="X-Kiosk-Key",
    scheme_name="KioskKey",
    auto_error=False,
)

authorization_scheme = APIKeyHeader(
    name="Authorization",
    auto_error=False,
)

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_session
from app.core.errors import device_unauthorized, member_only, session_invalid
from app.core.redis_client import redis_client
from app.core.security import hash_device_key
from app.models import KioskDevice


def session_key(session_id) -> str:
    return f"session:{session_id}"


def token_key(token: str) -> str:
    return f"session_token:{token}"


def parse_bearer(authorization: str | None) -> str | None:
    if authorization and authorization.startswith("Bearer "):
        token = authorization[7:].strip()
        return token or None
    return None


async def get_device(
    x_kiosk_key: str | None = Depends(x_kiosk_key_scheme),
    db: AsyncSession = Depends(get_session),
) -> KioskDevice:
    if not x_kiosk_key:
        raise device_unauthorized()
    device = (await db.execute(
        select(KioskDevice).where(
            KioskDevice.device_key_hash == hash_device_key(x_kiosk_key),
            KioskDevice.device_status == "ACTIVE",
            KioskDevice.revoked_at.is_(None),
        )
    )).scalar_one_or_none()
    if device is None:
        raise device_unauthorized()
    return device


async def require_session(
    session_id: uuid.UUID,
    authorization: str | None = Depends(authorization_scheme),
) -> dict:
    """경로의 session_id와 Bearer 세션 토큰이 짝이 맞는지 확인하고 세션 상태를 돌려줍니다."""
    token = parse_bearer(authorization)
    state = await redis_client.hgetall(session_key(session_id))
    if not state or not token or not secrets.compare_digest(state.get("token", ""), token):
        raise session_invalid()
    return state


# ── 회원 / 비회원 구분 ────────────────────────────────────────
# 세션을 시작하면(SES-01) 비회원(identity_status=unverified) 이고,
# 본인 확인(ACC-03)에 성공하면 회원(verified) 이 된다.
async def get_session_by_token(authorization: str | None) -> dict | None:
    """Bearer 세션 토큰으로 세션 상태를 찾는다. 없거나 만료되었으면 None."""
    token = parse_bearer(authorization)
    if not token:
        return None
    session_id = await redis_client.get(token_key(token))
    if not session_id:
        return None
    state = await redis_client.hgetall(session_key(session_id))
    if not state or not secrets.compare_digest(state.get("token", ""), token):
        return None
    return {**state, "session_id": session_id}


def is_member(state: dict | None) -> bool:
    return bool(state and state.get("identity_status") == "verified"
                and state.get("member_id"))


async def optional_session(
    authorization: str | None = Depends(authorization_scheme),
) -> dict | None:
    """세션이 있으면 상태를, 없으면 None 을 돌려준다 (비회원도 볼 수 있는 API 용)."""
    return await get_session_by_token(authorization)


async def require_member(
    authorization: str | None = Depends(authorization_scheme),
) -> dict:
    """본인 확인이 끝난 회원 세션만 통과. 세션이 없으면 401, 비회원이면 403 MEMBER_ONLY."""
    state = await get_session_by_token(authorization)
    if state is None:
        raise session_invalid()
    if not is_member(state):
        raise member_only()
    return state
