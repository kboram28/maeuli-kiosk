"""장터(공동구매) 상품 등록·수정 — 관리자(마트 담당자) API.
[백엔드 추가] 261125 — 사용자 결정: 지금까지 상품(market_product)은 전부 모델팀 Mock
(scripts/seed_market.py)이었고, 실제 마트 사장님이 상품을 올릴 방법이 없었다. 회차 만들기
(BE-038)와 같은 구조로 등록·수정 API를 신설한다."""
from app.models.mvp import MarketProduct
from tests.conftest import db_run

MART_ID = "MART-001"


def admin_token(client, login_id="mart", password="mart1234"):
    r = client.post("/admin/auth/sessions", json={"login_id": login_id, "password": password})
    assert r.status_code == 200, r.text
    return r.json()["admin_token"]


def _cleanup(product_ids: list[str]):
    async def f(s):
        for pid in product_ids:
            row = await s.get(MarketProduct, pid)
            if row is not None:
                await s.delete(row)
        await s.commit()
    db_run(f)


def test_mart_staff_creates_product_with_defaults(client):
    token = admin_token(client)
    r = client.post("/admin/market/products", headers={"Authorization": f"Bearer {token}"}, json={
        "product_name": "시험용 양배추",
    })
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["mart_id"] == MART_ID  # MART_STAFF는 안 보내도 로그인한 계정의 마트로 채워짐
    assert body["category"] == "그 밖에"  # 안 보내면 기본 분류
    assert body["is_active"] is True
    product_id = body["product_id"]
    try:
        r2 = client.get("/admin/market/products", headers={"Authorization": f"Bearer {token}"})
        assert r2.status_code == 200, r2.text
        assert any(p["product_id"] == product_id for p in r2.json()["products"])
    finally:
        _cleanup([product_id])


def test_create_product_with_full_fields(client):
    token = admin_token(client)
    r = client.post("/admin/market/products", headers={"Authorization": f"Bearer {token}"}, json={
        "product_name": "시험용 두부", "category": "유제품",
        "spec_capacity": "300g", "spec_package": "모", "spec_count": "1모",
        "spec_note": "국산콩", "price_hint": 2500,
    })
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["category"] == "유제품" and body["price_hint"] == 2500
    assert body["spec_capacity"] == "300g" and body["expected_price_as_of"] is not None
    try:
        pass
    finally:
        _cleanup([body["product_id"]])


def test_create_product_rejects_other_mart(client):
    token = admin_token(client)
    r = client.post("/admin/market/products", headers={"Authorization": f"Bearer {token}"}, json={
        "mart_id": "MART-OTHER", "product_name": "다른 마트 상품",
    })
    assert r.status_code == 403, r.text


def test_create_product_rejects_empty_name(client):
    token = admin_token(client)
    r = client.post("/admin/market/products", headers={"Authorization": f"Bearer {token}"}, json={
        "product_name": "",
    })
    assert r.status_code == 400, r.text  # pydantic 검증 실패는 이 서버의 공통 VALIDATION_FAILED(400)로 옴
    assert r.json()["error_code"] == "VALIDATION_FAILED"


def test_patch_product_updates_fields_and_hide_shows_in_include_inactive(client):
    token = admin_token(client)
    created = client.post("/admin/market/products", headers={"Authorization": f"Bearer {token}"}, json={
        "product_name": "시험용 상추", "price_hint": 1000,
    }).json()
    product_id = created["product_id"]
    try:
        r = client.patch(f"/admin/market/products/{product_id}",
                         headers={"Authorization": f"Bearer {token}"},
                         json={"price_hint": 1500, "category": "채소"})
        assert r.status_code == 200, r.text
        assert r.json()["price_hint"] == 1500 and r.json()["category"] == "채소"

        hide = client.patch(f"/admin/market/products/{product_id}",
                            headers={"Authorization": f"Bearer {token}"}, json={"is_active": False})
        assert hide.status_code == 200 and hide.json()["is_active"] is False

        default_list = client.get("/admin/market/products", headers={"Authorization": f"Bearer {token}"}).json()
        assert all(p["product_id"] != product_id for p in default_list["products"])  # 숨기면 기본 목록에 안 보임

        with_inactive = client.get("/admin/market/products", params={"include_inactive": True},
                                   headers={"Authorization": f"Bearer {token}"}).json()
        assert any(p["product_id"] == product_id for p in with_inactive["products"])  # 되살릴 때는 보임
    finally:
        _cleanup([product_id])


def test_patch_product_rejects_other_marts_product(client):
    token = admin_token(client)
    mine = client.post("/admin/market/products", headers={"Authorization": f"Bearer {token}"}, json={
        "product_name": "시험용 오이",
    }).json()
    product_id = mine["product_id"]
    try:
        async def set_other_mart(s):
            row = await s.get(MarketProduct, product_id)
            row.mart_id = "MART-OTHER"
            await s.commit()
        db_run(set_other_mart)

        r = client.patch(f"/admin/market/products/{product_id}",
                         headers={"Authorization": f"Bearer {token}"}, json={"price_hint": 1})
        assert r.status_code == 403, r.text
    finally:
        _cleanup([product_id])


def test_patch_missing_product_is_404(client):
    token = admin_token(client)
    r = client.patch("/admin/market/products/no-such-product",
                     headers={"Authorization": f"Bearer {token}"}, json={"price_hint": 1})
    assert r.status_code == 404, r.text
