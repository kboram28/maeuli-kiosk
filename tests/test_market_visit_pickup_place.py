"""FE 요청(261106·261108) — 신청내역 맨 위 줄에 쓸 「받는 곳」 칸, 마감 시각 기본값.
받는 곳(pickup_place)을 market_visit에 추가하고(arrival_time_text와 분리), 관리자가
요청 마감을 비워 보내면 서버가 "방문 2일 전 18시(KST)"로 채우는지 확인한다(팀 결정: 가)."""
import uuid
from datetime import date, datetime, timedelta, timezone

from sqlalchemy import select

from app.api.market import default_order_deadline
from app.core.time import to_kst_iso
from app.models.mvp import MarketRequest, MarketRequestItem, MarketVisit
from tests.conftest import PARK, db_run

VILLAGE_ID = "00000000-0000-0000-0000-00000000a001"


def admin_token(client, login_id="mart", password="mart1234"):
    r = client.post("/admin/auth/sessions", json={"login_id": login_id, "password": password})
    assert r.status_code == 200, r.text
    return r.json()["admin_token"]


def _cleanup_visits(visit_ids: list[str]):
    async def f(s):
        for vid in visit_ids:
            row = await s.get(MarketVisit, vid)
            if row is not None:
                await s.delete(row)
        await s.commit()
    db_run(f)


def test_default_order_deadline_is_two_days_before_6pm_kst():
    assert default_order_deadline(date(2026, 11, 10)) == datetime(
        2026, 11, 8, 18, 0, tzinfo=default_order_deadline(date(2026, 11, 10)).tzinfo)
    assert to_kst_iso(default_order_deadline(date(2026, 11, 10))) == "2026-11-08T18:00:00+09:00"


def test_create_visit_without_deadline_fills_default(client):
    token = admin_token(client)
    visit_date = (datetime.now(timezone.utc).date() + timedelta(days=10)).isoformat()
    r = client.post("/admin/market/visits", headers={"Authorization": f"Bearer {token}"}, json={
        "mart_id": "MART-001", "village_ids": [VILLAGE_ID],
        "visit_date": visit_date, "pickup_place": "마을회관 앞",
    })
    assert r.status_code == 200, r.text
    visit = r.json()["visits"][0]
    expected = to_kst_iso(default_order_deadline(date.fromisoformat(visit_date)))
    assert visit["order_deadline_at"] == expected
    assert visit["pickup_place"] == "마을회관 앞"
    try:
        r2 = client.get("/admin/market/visits", headers={"Authorization": f"Bearer {token}"})
        item = next(v for v in r2.json()["visits"] if v["visit_id"] == visit["visit_id"])
        assert item["pickup_place"] == "마을회관 앞"
    finally:
        _cleanup_visits([visit["visit_id"]])


def test_patch_updates_pickup_place(client):
    token = admin_token(client)
    visit_date = (datetime.now(timezone.utc).date() + timedelta(days=10)).isoformat()
    r = client.post("/admin/market/visits", headers={"Authorization": f"Bearer {token}"}, json={
        "mart_id": "MART-001", "village_ids": [VILLAGE_ID], "visit_date": visit_date,
    })
    visit_id = r.json()["visits"][0]["visit_id"]
    try:
        assert r.json()["visits"][0]["pickup_place"] is None
        r2 = client.patch(f"/admin/market/visits/{visit_id}",
                          headers={"Authorization": f"Bearer {token}"},
                          json={"pickup_place": "경로당 앞"})
        assert r2.status_code == 200, r2.text
        assert r2.json()["pickup_place"] == "경로당 앞"
    finally:
        _cleanup_visits([visit_id])


def test_patch_null_clears_pickup_place(client):
    # [백엔드 추가] 261112 — PM 지적: pickup_place에 null을 보내도 기존 값이 안 지워지던 버그
    token = admin_token(client)
    visit_date = (datetime.now(timezone.utc).date() + timedelta(days=10)).isoformat()
    r = client.post("/admin/market/visits", headers={"Authorization": f"Bearer {token}"}, json={
        "mart_id": "MART-001", "village_ids": [VILLAGE_ID],
        "visit_date": visit_date, "pickup_place": "경로당 앞",
    })
    visit_id = r.json()["visits"][0]["visit_id"]
    try:
        r2 = client.patch(f"/admin/market/visits/{visit_id}",
                          headers={"Authorization": f"Bearer {token}"},
                          json={"pickup_place": None})
        assert r2.status_code == 200, r2.text
        assert r2.json()["pickup_place"] is None

        # 필드를 아예 안 보내면("생략") 기존 값이 그대로 유지돼야 한다
        r3 = client.patch(f"/admin/market/visits/{visit_id}",
                          headers={"Authorization": f"Bearer {token}"},
                          json={"pickup_place": "다시 채움"})
        assert r3.json()["pickup_place"] == "다시 채움"
        r4 = client.patch(f"/admin/market/visits/{visit_id}",
                          headers={"Authorization": f"Bearer {token}"},
                          json={"arrival_time_text": "오전 9시"})
        assert r4.status_code == 200, r4.text
        assert r4.json()["pickup_place"] == "다시 채움"
    finally:
        _cleanup_visits([visit_id])


def test_create_visit_rejects_pickup_place_over_100_chars(client):
    # [백엔드 추가] 261110 — PM 확인 요청: 100자 넘으면 500이 아니라 깨끗하게 거부돼야 한다
    token = admin_token(client)
    visit_date = (datetime.now(timezone.utc).date() + timedelta(days=10)).isoformat()
    r = client.post("/admin/market/visits", headers={"Authorization": f"Bearer {token}"}, json={
        "mart_id": "MART-001", "village_ids": [VILLAGE_ID],
        "visit_date": visit_date, "pickup_place": "A" * 101,
    })
    assert r.status_code == 400, r.text
    assert r.json()["error_code"] == "VALIDATION_FAILED"


def test_patch_rejects_pickup_place_over_100_chars(client):
    token = admin_token(client)
    visit_date = (datetime.now(timezone.utc).date() + timedelta(days=10)).isoformat()
    r = client.post("/admin/market/visits", headers={"Authorization": f"Bearer {token}"}, json={
        "mart_id": "MART-001", "village_ids": [VILLAGE_ID], "visit_date": visit_date,
    })
    visit_id = r.json()["visits"][0]["visit_id"]
    try:
        r2 = client.patch(f"/admin/market/visits/{visit_id}",
                          headers={"Authorization": f"Bearer {token}"},
                          json={"pickup_place": "A" * 101})
        assert r2.status_code == 400, r2.text
        assert r2.json()["error_code"] == "VALIDATION_FAILED"
    finally:
        _cleanup_visits([visit_id])


def test_kiosk_visit_list_includes_pickup_place(kiosk):
    visit_id = f"be_pickup_test_{uuid.uuid4().hex[:8]}"
    deadline = datetime.now(timezone.utc) + timedelta(hours=5)

    async def make(s):
        s.add(MarketVisit(
            visit_id=visit_id, mart_id="MART-001", village_id=VILLAGE_ID,
            visit_date=date.today() + timedelta(days=1),
            arrival_time_text="오전 10시부터", pickup_place="마을회관 앞", visit_status="OPEN",
            order_deadline_at=deadline, created_at=datetime.now(timezone.utc)))
        await s.commit()
    db_run(make)
    k = kiosk(None)
    try:
        r = k.get("/market/visits")
        assert r.status_code == 200, r.text
        item = next(v for v in r.json()["visits"] if v["visit_id"] == visit_id)
        assert item["pickup_place"] == "마을회관 앞"
        assert item["arrival_time_text"] == "오전 10시부터"
    finally:
        _cleanup_visits([visit_id])


def test_my_market_requests_includes_visit_pickup_and_time_fields(client, kiosk):
    visit_id = f"be_pickup_req_test_{uuid.uuid4().hex[:8]}"
    deadline = datetime.now(timezone.utc) + timedelta(hours=5)

    async def make(s):
        s.add(MarketVisit(
            visit_id=visit_id, mart_id="MART-001", visit_date=date.today() + timedelta(days=1),
            arrival_time_text="오후 2시부터", pickup_place="경로당 앞", visit_status="OPEN",
            order_deadline_at=deadline, created_at=datetime.now(timezone.utc)))
        await s.commit()
    db_run(make)

    k = kiosk(PARK)
    try:
        product = k.get("/market/products").json()["products"][0]["product_id"]
        cart_id = k.post("/market/cart/items",
                         json={"visit_id": visit_id, "product_id": product, "quantity": 1}).json()["cart_id"]
        r = k.post("/market/requests", json={"cart_id": cart_id, "confirmed": True})
        assert r.status_code in (200, 201), r.text

        r2 = k.get("/me/market-requests")
        group = next(v for v in r2.json()["visits"] if v["visit_id"] == visit_id)
        assert group["pickup_place"] == "경로당 앞"
        assert group["arrival_time_text"] == "오후 2시부터"
        assert group["order_deadline_at"] is not None
    finally:
        async def cleanup(s):
            request_ids = (await s.execute(
                select(MarketRequest.request_id).where(MarketRequest.visit_id == visit_id))).scalars().all()
            if request_ids:
                await s.execute(MarketRequestItem.__table__.delete().where(
                    MarketRequestItem.request_id.in_(request_ids)))
                await s.execute(MarketRequest.__table__.delete().where(
                    MarketRequest.request_id.in_(request_ids)))
            await s.commit()
        db_run(cleanup)
        _cleanup_visits([visit_id])
