"""키오스크 공통: 단말 인증 (명세서 v14 1장).

X-Kiosk-Key로 단말을 확인하고, 그 단말의 마을을 정합니다.
키가 없거나 폐기된 키 → 401 DEVICE_UNAUTHORIZED
"""
import logging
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
from app.core.access_log import note_session  # [AI 추가] 261106 백엔드 담당 로그
from app.core.security import hash_device_key
from app.models import KioskDevice


logger = logging.getLogger(__name__)

SOURCE = "app/core/kiosk.py"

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


def _device_matches(state: dict, x_kiosk_key: str | None) -> bool:
    """[인증 강화] 모든 키오스크 API 는 X-Kiosk-Key 를 함께 보낸다. 세션은 발급한 단말에 묶여 있어서
    단말 키가 없거나 다른 단말의 키면 이 세션을 인정하지 않는다.
    (다른 마을 단말에서 발급된 세션 토큰이 이 단말에서 쓰이는 것을 막는다.)
    예전 세션(해시 없음)은 검사하지 않는다."""
    saved = state.get("device_key_hash")
    if not saved:
        return True
    if not x_kiosk_key:
        return False
    return secrets.compare_digest(hash_device_key(x_kiosk_key), saved)


async def _log_device_mismatch(session_id) -> None:
    """[인증 강화] 다른 단말에서 세션을 쓰려 한 시도를 audit_log 에 남긴다. 기록 실패가 요청을 막지 않게 한다."""
    try:
        from app.core.audit import write_audit
        from app.core.db import SessionLocal
        async with SessionLocal() as db:
            write_audit(db, stage="SAVE", actor_type="SYSTEM", result="FAILURE",
                        session_id=uuid.UUID(str(session_id)), target_type="kiosk_session",
                        target_id=str(session_id), error_code="SESSION_INVALID")
            await db.commit()
    except Exception:
        logger.warning(f"[kiosk] device_mismatch_save_failed session_id=%s ({SOURCE})", session_id, exc_info=True)  # [백엔드 수정] 261106 로그에 한글을 남기지 않는다


async def _touch(session_id, token: str, state: dict) -> None:
    """[인증 강화] 세션을 쓸 때마다 만료 시간을 처음 정해진 시간만큼 다시 늘린다.
    (대화 도중에 세션이 갑자기 끊기지 않게 하고, 오래 안 쓰면 그대로 만료되게 함)"""
    ttl = int(state.get("ttl_sec") or 1800)
    await redis_client.expire(session_key(session_id), ttl)
    await redis_client.expire(token_key(token), ttl)
    # # 백엔드 담당 로그 # #
    note_session(session_id)  # [AI 추가] 261106 [http] 요청 로그에 세션 앞자리 (app/core/access_log.py)
    # # 백엔드 담당 로그 # #


async def require_session(
    session_id: uuid.UUID,
    authorization: str | None = Depends(authorization_scheme),
    x_kiosk_key: str | None = Depends(x_kiosk_key_scheme),
) -> dict:
    """경로의 session_id와 Bearer 세션 토큰이 짝이 맞는지 확인하고 세션 상태를 돌려줍니다."""
    token = parse_bearer(authorization)
    state = await redis_client.hgetall(session_key(session_id))
    if not state or not token or not secrets.compare_digest(state.get("token", ""), token):
        raise session_invalid()
    if not _device_matches(state, x_kiosk_key):
        await _log_device_mismatch(session_id)
        raise session_invalid()
    await _touch(session_id, token, state)
    return state


# ── 회원 / 비회원 구분 ────────────────────────────────────────
# 세션을 시작하면(SES-01) 비회원(identity_status=unverified) 이고,
# 본인 확인(ACC-03)에 성공하면 회원(verified) 이 된다.
async def get_session_by_token(
    authorization: str | None, x_kiosk_key: str | None = None
) -> dict | None:
    """Bearer 세션 토큰으로 세션 상태를 찾는다. 없거나 만료되었거나 다른 단말의 세션이면 None."""
    token = parse_bearer(authorization)
    if not token:
        return None
    session_id = await redis_client.get(token_key(token))
    if not session_id:
        return None
    state = await redis_client.hgetall(session_key(session_id))
    if not state or not secrets.compare_digest(state.get("token", ""), token):
        return None
    if not _device_matches(state, x_kiosk_key):
        await _log_device_mismatch(session_id)
        return None
    await _touch(session_id, token, state)
    return {**state, "session_id": session_id}


def is_member(state: dict | None) -> bool:
    return bool(state and state.get("identity_status") == "verified"
                and state.get("member_id"))


async def optional_session(
    authorization: str | None = Depends(authorization_scheme),
    x_kiosk_key: str | None = Depends(x_kiosk_key_scheme),
) -> dict | None:
    """세션이 있으면 상태를, 없으면 None 을 돌려준다 (비회원도 볼 수 있는 API 용)."""
    return await get_session_by_token(authorization, x_kiosk_key)


async def require_member(
    authorization: str | None = Depends(authorization_scheme),
    x_kiosk_key: str | None = Depends(x_kiosk_key_scheme),
) -> dict:
    """본인 확인이 끝난 회원 세션만 통과. 세션이 없으면 401, 비회원이면 403 MEMBER_ONLY."""
    state = await get_session_by_token(authorization, x_kiosk_key)
    if state is None:
        raise session_invalid()
    if not is_member(state):
        raise member_only()
    return state



async def require_valid_session(
    authorization: str | None = Depends(authorization_scheme),
    x_kiosk_key: str | None = Depends(x_kiosk_key_scheme),
) -> dict:
    """비회원(본인 확인 전)도 쓸 수 있지만 유효한 세션은 필요한 API 용 (명세: SESSION_INVALID)."""
    state = await get_session_by_token(authorization, x_kiosk_key)
    if state is None:
        raise session_invalid()
    return state
