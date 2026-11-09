"""장터 시드 — 모델 담당의 Mock 상품·방문 일정(app/ai/mocks/mock_data.py)을 DB 에 넣습니다.

[백엔드 연동] 모델이 USE_MOCK=false 로 실제 백엔드 장터 API 를 호출해도
Mock 과 같은 상품·일정이 나오도록 하기 위한 개발용 스크립트입니다. 여러 번 실행해도 같은 결과입니다.

실행: docker compose run --rm api python -m scripts.seed_market
"""
import asyncio
from datetime import date, datetime, timedelta, timezone

from sqlalchemy import delete, select

from app.ai.mocks.mock_data import MOCK_MARKET_PRODUCT_LIST, MOCK_MARKET_VISIT_LIST
from app.core.db import SessionLocal
from app.core.time import KST
from app.models.mvp import MarketProduct, MarketRequest, MarketRequestItem, MarketVisit, Member, Village

# [백엔드 추가] 261027 — 프론트 요청(G4 시연): 관리자 화면의 품목 회신·수령 기록은 주문 마감이
# 지나야만 쓸 수 있는데, 위 MOCK_MARKET_VISIT_LIST는 전부 "내일 이후"로 옮겨서 항상 마감 전이다.
# MART-001에 마감이 이미 지난 방문 + 주문을 하나 고정으로 만들어 둔다.
DEMO_CLOSED_VISIT_ID = "VISIT-DEMO-CLOSED"
DEMO_CLOSED_REQUEST_ID = "mreq_demo_closed001"


def to_dt(value: str | None) -> datetime:
    if not value:
        return datetime.now(timezone.utc)
    dt = datetime.fromisoformat(value)
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


async def main() -> None:
    async with SessionLocal() as s:
        # 방문 일정은 실제 마을(첫 번째 마을)에 연결한다. 대기 화면(SES-06)의 다음 장날이 마을별로 나오도록 하기 위함.
        village = (await s.execute(Village.__table__.select())).first()
        village_id = str(village.village_id) if village else None

        # 시연용: 방문 날짜를 오늘 기준으로 옮긴다 (가장 이른 방문이 내일이 되도록 모두 같은 만큼 이동)
        today = datetime.now(KST).date()
        first = min(date.fromisoformat(v["visit_date"]) for v in MOCK_MARKET_VISIT_LIST)
        shift = timedelta(days=(today + timedelta(days=1) - first).days)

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
                updated_by_account_id=p.get("updated_by_account_id"),
                # [백엔드 추가] 261027 — 프론트 요청(6분류: 채소·과일·고기·유제품·생선·그 밖에).
                # 전엔 category를 안 넣어서 재시드할 때마다 비어 있었다.
                category=p.get("category") or "그 밖에",
                image_key=p["product_id"], is_virtual=True,   # 가상 자료 (명세: is_virtual 로 표시)
                expected_price_as_of=datetime.now(timezone.utc)))
        for v in MOCK_MARKET_VISIT_LIST:
            s.add(MarketVisit(
                visit_id=v["visit_id"], mart_id=v.get("mart_id"),
                mart_name=f"가상마트({v.get('mart_id')})",   # 마트 정보 테이블이 생기기 전까지의 가상 이름
                village_id=village_id or v.get("village_id"),
                visit_date=date.fromisoformat(v["visit_date"]) + shift,
                arrival_time_text=v.get("arrival_time_text"),
                pickup_place=v.get("pickup_place"),  # [백엔드 추가] 261109
                order_deadline_at=to_dt(v["order_deadline_at"]) + shift,
                visit_status=v.get("visit_status", "OPEN"),
                cancel_reason=v.get("cancel_reason") or None,
                created_by_account_id=v.get("created_by_account_id"),
                created_at=to_dt(v.get("created_at"))))
        await s.flush()

        # 마감이 지난 MART-001 방문 + 주문 1건 (관리자 화면 회신·수령 기록 시연용)
        await s.execute(delete(MarketRequestItem).where(
            MarketRequestItem.request_id == DEMO_CLOSED_REQUEST_ID))
        await s.execute(delete(MarketRequest).where(
            MarketRequest.request_id == DEMO_CLOSED_REQUEST_ID))
        await s.execute(delete(MarketVisit).where(MarketVisit.visit_id == DEMO_CLOSED_VISIT_ID))
        s.add(MarketVisit(
            visit_id=DEMO_CLOSED_VISIT_ID, mart_id="MART-001", mart_name="가상마트(MART-001)",
            village_id=village_id, visit_date=today + timedelta(days=1),
            arrival_time_text="오전 10시부터", pickup_place="마을회관 앞",
            order_deadline_at=datetime.now(timezone.utc) - timedelta(hours=1),  # 이미 마감
            visit_status="OPEN", created_at=datetime.now(timezone.utc)))
        await s.flush()

        member = (await s.execute(select(Member).limit(1))).scalars().first()
        if member:
            s.add(MarketRequest(
                request_id=DEMO_CLOSED_REQUEST_ID, member_id=str(member.member_id),
                visit_id=DEMO_CLOSED_VISIT_ID, cart_id="cart_demo_closed001",
                request_status="SUBMITTED",
                submitted_at=datetime.now(timezone.utc) - timedelta(hours=2)))
            await s.flush()
            s.add(MarketRequestItem(
                request_item_id="mreqi_demo_closed001", request_id=DEMO_CLOSED_REQUEST_ID,
                product_id="p_001", product_name="계란", quantity=2,
                unit_price_hint=8500, item_status="REQUESTED", item_version=1))
            s.add(MarketRequestItem(
                request_item_id="mreqi_demo_closed002", request_id=DEMO_CLOSED_REQUEST_ID,
                product_id="p_011", product_name="양파", quantity=1,
                unit_price_hint=1874, item_status="REQUESTED", item_version=1))
        await s.commit()
        print(f"상품 {len(MOCK_MARKET_PRODUCT_LIST)}건, 방문 일정 {len(MOCK_MARKET_VISIT_LIST)}건을 넣었습니다.")
        print(f"마감 지난 시연용 방문({DEMO_CLOSED_VISIT_ID}) + 주문 1건을 넣었습니다"
              + ("." if member else " (회원이 없어 주문은 생략)."))


if __name__ == "__main__":
    asyncio.run(main())
