"""설정값(app_config) 읽기. 명세서 1.5: 값으로 바뀌는 규칙은 설정값에 둡니다."""
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import AppConfig

# DB에 값이 없을 때 쓰는 기본값
DEFAULTS: dict[str, str] = {
    "session.ttl_minutes": "30",
    "identity.lock_short_count": "5",       # 같은 단말 5회 → 1분
    "identity.lock_short_minutes": "1",
    "identity.lock_long_count": "10",       # 같은 단말 10회 → 30분
    "identity.lock_long_minutes": "30",
    "identity.account_lock_total": "15",    # 30분 잠금 이후 합계 15회 이상 → 계정 잠금
    "idle.refresh_after_sec": "60",
    "seed.version": "unknown",
}


async def get_config(db: AsyncSession, key: str) -> str:
    row = await db.get(AppConfig, key)
    return row.config_value if row else DEFAULTS[key]


async def get_config_int(db: AsyncSession, key: str) -> int:
    try:
        return int(await get_config(db, key))
    except ValueError:
        return int(DEFAULTS[key])