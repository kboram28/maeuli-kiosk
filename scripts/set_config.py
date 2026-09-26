"""설정값(app_config)을 바꾼다. 시연 서버에서 결과 보고를 작업일 전에도 열 때 쓴다.

  docker compose exec api python -m scripts.set_config help.allow_completion_before_work_date true
  docker compose exec api python -m scripts.set_config help.allow_completion_before_work_date false   # 운영 기본값
  docker compose exec api python -m scripts.set_config                                                # 현재 값 보기
"""
import asyncio
import sys

from sqlalchemy import select

from app.core.app_config import DEFAULTS
from app.core.db import SessionLocal
from app.models import AppConfig


async def main(argv: list[str]) -> None:
    async with SessionLocal() as s:
        if len(argv) != 2:
            rows = {r.config_key: r.config_value for r in (await s.execute(select(AppConfig))).scalars()}
            for key, default in DEFAULTS.items():
                print(f"{key} = {rows.get(key, default)}" + ("" if key in rows else "  (기본값)"))
            return
        key, value = argv
        if key not in DEFAULTS:
            raise SystemExit(f"모르는 설정값입니다: {key}")
        row = await s.get(AppConfig, key)
        if row:
            row.config_value = value
        else:
            s.add(AppConfig(config_key=key, config_value=value, description=key))
        await s.commit()
        print(f"{key} = {value}")


if __name__ == "__main__":
    asyncio.run(main(sys.argv[1:]))
