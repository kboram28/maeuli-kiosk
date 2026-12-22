"""수량·인원 상한. [백엔드 추가] 261222 — 보안 점검 4 (app/core/input_limits.py).

예전에는 1 이상만 검사해서 999999999개가 그대로 저장되고, 2147483648 처럼 DB 정수 범위를 넘는 값은 500 이 났다.
"""
from datetime import date, timedelta

from app.core.input_limits import MAX_HEADCOUNT, MAX_ITEM_QUANTITY
from tests.conftest import PARK
from tests.test_market_idle import _visit_and_product


def test_cart_quantity_upper_bound(kiosk):
    k = kiosk(PARK)
    visit, product = _visit_and_product(k)
    k.delete("/market/cart", params={"visit_id": visit})
    try:
        for bad in (MAX_ITEM_QUANTITY + 1, 2147483648, 10**12):
            r = k.post("/market/cart/items", json={"visit_id": visit, "product_id": product, "quantity": bad})
            assert r.status_code == 400 and r.json()["error_code"] == "VALIDATION_FAILED", (bad, r.text)
        # 상한까지는 된다
        half = MAX_ITEM_QUANTITY // 2 + 1
        added = k.post("/market/cart/items", json={"visit_id": visit, "product_id": product, "quantity": half})
        assert added.status_code in (200, 201), added.text
        # 같은 상품을 다시 담아 합계가 넘으면 거절
        again = k.post("/market/cart/items", json={"visit_id": visit, "product_id": product, "quantity": half})
        assert again.status_code == 400 and again.json()["user_sentences"], again.text
        # 수량 바꾸기도 상한 확인
        item_id = added.json()["cart_item_id"]
        assert k.patch(f"/market/cart/items/{item_id}", json={"quantity": MAX_ITEM_QUANTITY + 1}).status_code == 400
        assert k.patch(f"/market/cart/items/{item_id}", json={"quantity": MAX_ITEM_QUANTITY}).status_code == 200
    finally:
        k.delete("/market/cart", params={"visit_id": visit})


def test_help_request_headcount_upper_bound(kiosk):
    k = kiosk(PARK)
    work_date = (date.today() + timedelta(days=3)).isoformat()
    base = {"work_date": work_date, "place": "마을회관", "task": "제초", "confirmed": True,
            "time_slot": {"code": "MORNING", "label": "오전"}}
    for bad in (MAX_HEADCOUNT + 1, 2147483648):
        r = k.post("/help-requests", json={**base, "headcount": bad})
        assert r.status_code == 400 and r.json()["error_code"] == "VALIDATION_FAILED", (bad, r.text)
