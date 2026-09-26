"""결과 보고 시연 모집을 보고 전 상태로 되돌린다. 리허설 뒤 여러 번 돌려도 같은 결과다.

실행: docker compose exec api python -m scripts.reset_demo_completion
(김영수 1948-03-12 로 본인 확인 → 내가 올린 모집 → 결과 보고)
"""
import asyncio

from app.core.db import SessionLocal
from scripts.demo_completion import reset_demo_completion


async def main() -> None:
    async with SessionLocal() as s:
        print(await reset_demo_completion(s))


if __name__ == "__main__":
    asyncio.run(main())
