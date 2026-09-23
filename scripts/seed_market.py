"""장터 시드 — 모델 담당의 Mock 상품·방문 일정(app/ai/mocks/mock_data.py)을 DB 에 넣습니다.

[백엔드 연동] 모델이 USE_MOCK=false 로 실제 백엔드 장터 API 를 호출해도
Mock 과 같은 상품·일정이 나오도록 하기 위한 개발용 스크립트입니다. 여러 번 실행해도 같은 결과입니다.

실행: docker compose run --rm api python -m scripts.seed_market
"""
import asyncio
from datetime import datetime, timezone

from sqlalchemy import delete

from app.ai.mocks.mock_data import MOCK_MARKET_PRODUCT_LIST, MOCK_MARKET_VISIT_LIST
from app.core.db import SessionLocal
from app.models.mvp import MarketProduct, MarketVisit


def to_dt(value: str | None) -> datetime:
    if not value:
        return datetime.now(timezone.utc)
    dt = datetime.fromisoformat(value)
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


async def main() -> None:
    async with SessionLocal() as s:
        await s.execute(delete(MarketProduct))
        await s.execute(delete(MarketVisit))
        for p in MOCK_MARKET_PRODUCT_LIST:
            s.add(MarketProduct(
                product_id=p["product_id"], mart_id=p.get("mart_id"),
                product_name=p["product_name"],
                spec_capacity=p.get("spec_capacity") or None,
                spec_package=p.get("spec_package") or None,
                spec_count=p.get("spec_count") or None,
                spec_note=p.get("spec_note") or None,
                price_hint=p.get("price_hint"),
                is_active=bool(p.get("is_active", True)),
                updated_by_account_id=p.get("updated_by_account_id")))
        for v in MOCK_MARKET_VISIT_LIST:
            s.add(MarketVisit(
                visit_id=v["visit_id"], mart_id=v.get("mart_id"),
                village_id=v.get("village_id"),
                visit_date=datetime.fromisoformat(v["visit_date"]).date(),
                arrival_time_text=v.get("arrival_time_text"),
                order_deadline_at=to_dt(v["order_deadline_at"]),
                visit_status=v.get("visit_status", "OPEN"),
                cancel_reason=v.get("cancel_reason") or None,
                created_by_account_id=v.get("created_by_account_id"),
                created_at=to_dt(v.get("created_at"))))
        await s.commit()
        print(f"상품 {len(MOCK_MARKET_PRODUCT_LIST)}건, 방문 일정 {len(MOCK_MARKET_VISIT_LIST)}건을 넣었습니다.")


if __name__ == "__main__":
    asyncio.run(main())
