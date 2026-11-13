"""장터 방문 일정 현재 상태를 읽기 전용으로 확인한다 (AI-018 확인용 — 어느 환경에 OPEN 회차가 있는지 점검).

실행: docker compose exec -T api python -m scripts.check_market_visit_status
     (api-test/api-demo 컨테이너에서도 그대로 실행 가능)
"""
import asyncio
from datetime import datetime, timezone

from app.api.market import visit_status
from app.core.db import SessionLocal
from app.models.mvp import MarketVisit


async def main() -> None:
    async with SessionLocal() as s:
        visits = (await s.execute(
            MarketVisit.__table__.select().order_by(MarketVisit.visit_date.desc())
        )).all()
        now = datetime.now(timezone.utc)
        print(f"now(UTC)={now.isoformat()}  총 {len(visits)}건")
        for v in visits:
            st = visit_status(MarketVisit(**v._mapping))
            print(f"{v.visit_id:20s} {v.mart_name or '-':10s} visit_date={v.visit_date} "
                  f"deadline={v.order_deadline_at} status={st.code}({st.label}) raw={v.visit_status}")


if __name__ == "__main__":
    asyncio.run(main())
