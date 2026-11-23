"""GET /admin/market/visits requested_item_count — [백엔드 수정] 261123 FE-F23 Front 지적:
마트 게시판(가져올 물건 가짓수)과 기준이 달라서 같은 방문인데 목록 숫자가 더 컸다.
① 같은 물건(product_id)은 한 번만 센다 ② 품절(OUT_OF_STOCK)도 가져올 게 없어서 뺀다
(취소 CANCELLED는 이미 261030부터 빼고 있었음, 그대로 유지)."""
import uuid
from datetime import date, datetime, timedelta, timezone

from app.models.mvp import MarketRequest, MarketRequestItem, MarketVisit
from tests.conftest import db_run


def admin_token(client, login_id="mart", password="mart1234"):
    r = client.post("/admin/auth/sessions", json={"login_id": login_id, "password": password})
    assert r.status_code == 200, r.text
    return r.json()["admin_token"]


def _setup(items: list[dict]) -> str:
    visit_id = f"be_ric_test_{uuid.uuid4().hex[:8]}"
    request_id = f"be_ric_req_{uuid.uuid4().hex[:8]}"

    async def f(s):
        s.add(MarketVisit(
            visit_id=visit_id, mart_id="MART-001", visit_date=date.today() + timedelta(days=1),
            visit_status="OPEN", order_deadline_at=datetime.now(timezone.utc) + timedelta(hours=5),
            created_at=datetime.now(timezone.utc)))
        s.add(MarketRequest(
            request_id=request_id, member_id=str(uuid.uuid4()), visit_id=visit_id,
            cart_id=f"be_ric_cart_{uuid.uuid4().hex[:8]}", request_status="SUBMITTED",
            submitted_at=datetime.now(timezone.utc)))
        await s.flush()
        for i, item in enumerate(items):
            s.add(MarketRequestItem(
                request_item_id=f"be_ric_item_{uuid.uuid4().hex[:8]}", request_id=request_id,
                product_id=item.get("product_id"), product_name=item["product_name"],
                quantity=item.get("quantity", 1), item_status=item.get("item_status", "REQUESTED"),
                item_version=1))
        await s.commit()
    db_run(f)
    return visit_id


def _cleanup(visit_id: str):
    async def f(s):
        visit = await s.get(MarketVisit, visit_id)
        if visit is not None:
            await s.delete(visit)
            await s.commit()
    db_run(f)


def _count(client, token, visit_id) -> int:
    r = client.get("/admin/market/visits", headers={"Authorization": f"Bearer {token}"})
    assert r.status_code == 200, r.text
    return next(v for v in r.json()["visits"] if v["visit_id"] == visit_id)["requested_item_count"]


def test_same_product_counted_once(client):
    # 우유가 규격 있는 줄 · 없는 줄 두 번 주문됐어도(product_id 같음) 한 가지로 센다
    visit_id = _setup([
        {"product_id": "p_milk", "product_name": "우유", "quantity": 6},
        {"product_id": "p_milk", "product_name": "우유", "quantity": 6},
        {"product_id": "p_tofu", "product_name": "두부", "quantity": 1},
    ])
    try:
        token = admin_token(client)
        assert _count(client, token, visit_id) == 2
    finally:
        _cleanup(visit_id)


def test_out_of_stock_excluded_like_cancelled(client):
    visit_id = _setup([
        {"product_id": "p_a", "product_name": "계란", "item_status": "REQUESTED"},
        {"product_id": "p_b", "product_name": "라면", "item_status": "OUT_OF_STOCK"},
        {"product_id": "p_c", "product_name": "두부", "item_status": "CANCELLED"},
    ])
    try:
        token = admin_token(client)
        assert _count(client, token, visit_id) == 1
    finally:
        _cleanup(visit_id)


def test_free_text_items_without_product_id_counted_by_name(client):
    # 말로 요청해 product_id 가 없는 줄은 이름으로 구분해서 센다 (둘 다 합쳐 1개로 뭉개지지 않게)
    visit_id = _setup([
        {"product_id": None, "product_name": "호미", "quantity": 1},
        {"product_id": None, "product_name": "장갑", "quantity": 1},
    ])
    try:
        token = admin_token(client)
        assert _count(client, token, visit_id) == 2
    finally:
        _cleanup(visit_id)
