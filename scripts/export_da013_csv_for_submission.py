"""학원 제출용 — DA013 시험환경의 가상 회원·상품·주문을 CSV로 내보낸다.

[백엔드 추가] 261112 — PM 요청(데이터 활용 설명서 제출): 비밀번호·PIN 해시, 단말 키,
세션·토큰, 얼굴 특징값은 제외하고, 그 외 칸만 사람이 읽을 수 있게(이름·전화번호 복호화)
csv로 뽑는다. 전부 가상 자료(DA013 격리 합성 환경)라 개인정보가 아니다.

실행: docker compose -f docker-compose.test.yml exec -T api-test python -m scripts.export_da013_csv_for_submission
출력: /app/export/da013_members.csv, da013_products.csv, da013_orders.csv (컨테이너 안)
"""
import asyncio
import csv
import os

from sqlalchemy import select

from app.core.crypto import decrypt_text
from app.core.db import SessionLocal
from app.models.mvp import Member, MarketProduct, MarketRequest, MarketRequestItem

OUT_DIR = "/app/export"


async def main() -> None:
    os.makedirs(OUT_DIR, exist_ok=True)
    async with SessionLocal() as s:
        members = (await s.execute(select(Member))).scalars().all()
        with open(f"{OUT_DIR}/da013_members.csv", "w", newline="", encoding="utf-8-sig") as f:
            w = csv.writer(f)
            w.writerow(["member_id", "village_id", "name", "phone", "birth_date", "gender",
                       "registration_status", "created_at"])
            for m in members:
                w.writerow([m.member_id, m.village_id,
                           decrypt_text(m.name) if m.name else None,
                           decrypt_text(m.phone) if m.phone else None,
                           m.birth_date, m.gender, m.registration_status, m.created_at])
        print(f"members: {len(members)}건")

        products = (await s.execute(select(MarketProduct))).scalars().all()
        with open(f"{OUT_DIR}/da013_products.csv", "w", newline="", encoding="utf-8-sig") as f:
            w = csv.writer(f)
            w.writerow(["product_id", "mart_id", "product_name", "spec_capacity", "spec_package",
                       "spec_count", "spec_note", "price_hint", "category", "is_active", "is_virtual"])
            for p in products:
                w.writerow([p.product_id, p.mart_id, p.product_name, p.spec_capacity, p.spec_package,
                           p.spec_count, p.spec_note, p.price_hint, p.category, p.is_active, p.is_virtual])
        print(f"products: {len(products)}건")

        rows = (await s.execute(
            select(MarketRequest, MarketRequestItem)
            .join(MarketRequestItem, MarketRequestItem.request_id == MarketRequest.request_id)
        )).all()
        with open(f"{OUT_DIR}/da013_orders.csv", "w", newline="", encoding="utf-8-sig") as f:
            w = csv.writer(f)
            w.writerow(["request_id", "member_id", "visit_id", "request_status", "submitted_at",
                       "product_id", "product_name", "quantity", "unit_note", "unit_price_hint",
                       "item_status"])
            for req, item in rows:
                w.writerow([req.request_id, req.member_id, req.visit_id, req.request_status,
                           req.submitted_at, item.product_id, item.product_name, item.quantity,
                           item.unit_note, item.unit_price_hint, item.item_status])
        print(f"orders(품목 기준): {len(rows)}건")


if __name__ == "__main__":
    asyncio.run(main())
