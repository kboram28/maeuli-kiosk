"""일회성 정리 — HR001이 time_slot.code="AM"(서버가 모르는 값)으로 저장돼 있던 걸 바로잡는다.

[백엔드 추가] 261112 — Front 발견: 8002의 HR001(task="[합성시험] FE-T-008 ...")이
code="AM"/label="AM"으로 저장돼 있었음. app/api/pumasi_apply.py의 검사 구멍(같은 날
수정)으로 생긴 과거 자료 — 그 구멍은 고쳤고, 이미 잘못 들어간 이 한 건만 MORNING/오전으로
바로잡는다.

실행: docker compose -f docker-compose.test.yml exec -T api-test python -m scripts.fix_hr001_time_slot
"""
import asyncio

from app.core.db import SessionLocal
from app.models.mvp import HelpRequest


async def main() -> None:
    async with SessionLocal() as s:
        row = await s.get(HelpRequest, "HR001")
        if row is None:
            print("HR001 not found — nothing to do")
            return
        print(f"before: code={row.time_slot_code} label={row.time_slot_label}")
        row.time_slot_code = "MORNING"
        row.time_slot_label = "오전"
        await s.commit()
        print("after: code=MORNING label=오전")


if __name__ == "__main__":
    asyncio.run(main())
