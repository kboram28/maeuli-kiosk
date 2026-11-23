"""DA013 시험환경에 "지금 당장 주문 가능한"(마감 안 지난) 공동구매 회차를 항상 하나 유지한다.

[백엔드 추가] 261112 — PM 지적: FE-F51 같은 시험을 하려면 마감이 안 지난 OPEN 회차가
필요한데, scripts/seed_da013_test.py의 g4_visit_open·g4_visit_reply·g4_visit_1111은
S13·S14/S15·BE-T-009~013 각각 "특정 날짜·상태"가 고정돼야 하는 시나리오라 자동으로
날짜를 미루면 그 시나리오들이 깨진다. 그래서 그 셋은 그대로 두고, 이 전용 회차
(g4_visit_rolling) 하나만 매일 "오늘 기준 5일 뒤"로 밀어서 항상 열려 있게 한다.

실행: docker compose -f docker-compose.test.yml exec -T api-test python -m scripts.refresh_da013_rolling_visit
크론 설치(매일 새벽 4시 — crontab -e):
  0 4 * * * cd /root/mai && docker compose -f docker-compose.test.yml exec -T api-test python -m scripts.refresh_da013_rolling_visit >> /var/log/da013_visit_refresh.log 2>&1
"""
import asyncio
import uuid
from datetime import date, datetime, timedelta, timezone

from app.api.market import default_order_deadline
from app.core.db import SessionLocal
from app.models.mvp import MarketVisit

NS = uuid.UUID("c0a1a000-0000-4000-8000-000000da0013")
VILLAGE_ID = uuid.uuid5(NS, "g4_village")
MART_ID = "MART-001"  # [백엔드 수정] 261123 — mart/mart1234(명세서 기본 계정)와 마트 신분을 합쳤다(이전: "g4_mart").
VISIT_ID = "g4_visit_rolling"


async def main() -> None:
    async with SessionLocal() as s:
        visit_date = datetime.now(timezone.utc).date() + timedelta(days=5)
        deadline = default_order_deadline(visit_date)

        visit = await s.get(MarketVisit, VISIT_ID)
        if visit is None:
            # [백엔드 수정] 261123 — Front 지적: 받는 곳·시간이 비어 게시판에 대체 글자가 나왔음.
            # 다른 g4_ 방문과 같은 값으로 채운다(새로 만들 때만 — 이미 있는 행은 그대로 둔다).
            visit = MarketVisit(
                visit_id=VISIT_ID, mart_id=MART_ID, mart_name="[가상] 누리마트",
                arrival_time_text="오전 10시부터", pickup_place="마을회관 앞",
                village_id=str(VILLAGE_ID), created_at=datetime.now(timezone.utc))
            s.add(visit)
        visit.visit_date = visit_date
        visit.order_deadline_at = deadline
        visit.visit_status = "OPEN"
        visit.cancel_reason = None
        await s.commit()

        print(f"[refresh_da013_rolling_visit] {VISIT_ID} visit_date={visit_date} "
              f"order_deadline_at={deadline.isoformat()}")


if __name__ == "__main__":
    asyncio.run(main())
