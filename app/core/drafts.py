"""초안(draft) 저장소 (명세서 v15 1.1 초안 → 확인 → 확정 흐름).

여러 항목을 대화로 채우는 품앗이 모집·공동구매 요청은 초안에 담아 두었다가, 주민이 확인하면 한 번에 저장한다.
- 확정 전에는 업무 테이블에 저장하지 않고 Redis 에만 둔다.
- 초안은 세션이 끝나면(API-SES-05) 함께 지워지고, 세션 만료 시간과 같은 시간이 지나도 사라진다.
- 확정된 초안은 결과(result)를 남겨서, 같은 draft_id 로 다시 확정해도 처음 결과를 돌려준다.
"""
import json
import secrets
import string
from datetime import datetime, timedelta, timezone

from app.core.redis_client import redis_client

_ALPHABET = string.ascii_uppercase + string.digits
DEFAULT_TTL_SEC = 600


def _key(session_id, draft_id: str) -> str:
    return f"draft:{session_id}:{draft_id}"


def new_draft_id() -> str:
    return "drf_" + "".join(secrets.choice(_ALPHABET) for _ in range(6))


def expires_at(ttl_sec: int) -> datetime:
    return datetime.now(timezone.utc) + timedelta(seconds=ttl_sec)


async def load_draft(session_id, draft_id: str) -> dict | None:
    raw = await redis_client.get(_key(session_id, draft_id))
    return json.loads(raw) if raw else None


async def save_draft(session_id, draft: dict, ttl_sec: int = DEFAULT_TTL_SEC) -> None:
    await redis_client.set(_key(session_id, draft["draft_id"]),
                           json.dumps(draft, ensure_ascii=False, default=str), ex=ttl_sec)


async def list_drafts(session_id) -> list[dict]:
    drafts = []
    async for key in redis_client.scan_iter(match=f"draft:{session_id}:*"):
        raw = await redis_client.get(key)
        if raw:
            drafts.append(json.loads(raw))
    return drafts


async def delete_session_drafts(session_id) -> int:
    keys = [k async for k in redis_client.scan_iter(match=f"draft:{session_id}:*")]
    if keys:
        await redis_client.delete(*keys)
    return len(keys)
