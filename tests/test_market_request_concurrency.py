"""BE-058 회귀 테스트(장터) — 같은 장바구니를 동시에 두 번 확정해도 주문이 하나만 생기고,
"내 공동구매 내역" 화면에도 하나만 보이는지 확인한다.
04_확인자료/2026-11-02_BE058_확인자료.md 시나리오 5(장바구니 동시 중복 확정)를 자동 테스트로 고정."""
from concurrent.futures import ThreadPoolExecutor

from tests.conftest import PARK


def _visit_and_product(k):
    # [백엔드 수정] 261106 — visits[0]은 시드가 항상 넣는 "마감 지난 시연용 방문"(VISIT-DEMO-CLOSED)일 수
    # 있다. 마감이 지난 방문에 담은 장바구니는 제출 시점에 자동으로 다음 OPEN 방문으로 옮겨지므로(
    # app/api/market.py _clear_if_expired), 원래 visit로 조회한 개수는 그대로 0으로 남아 테스트가 깨진다.
    visits = k.get("/market/visits").json()["visits"]
    visit = next(v for v in visits if v["status"]["code"] == "OPEN")["visit_id"]
    product = k.get("/market/products").json()["products"][0]["product_id"]
    return visit, product


def _submit(k, cart_id: str):
    return k.post("/market/requests", json={"cart_id": cart_id, "confirmed": True})


def _request_count_for_visit(k, visit_id: str) -> int:
    visits = k.get("/me/market-requests").json()["visits"]
    group = next((v for v in visits if v["visit_id"] == visit_id), None)
    return group["request_count"] if group else 0


def test_same_cart_concurrent_submit_creates_one_request_and_my_page_shows_one(kiosk):
    k = kiosk(PARK)
    visit, product = _visit_and_product(k)
    k.delete("/market/cart", params={"visit_id": visit})   # 이전 실행이 남긴 장바구니 정리
    before = _request_count_for_visit(k, visit)
    cart_id = k.post("/market/cart/items",
                     json={"visit_id": visit, "product_id": product, "quantity": 1}).json()["cart_id"]

    with ThreadPoolExecutor(max_workers=2) as pool:
        f1 = pool.submit(_submit, k, cart_id)
        f2 = pool.submit(_submit, k, cart_id)
        r1, r2 = f1.result(), f2.result()

    assert {r1.status_code, r2.status_code} <= {200, 201}, (r1.status_code, r1.text, r2.status_code, r2.text)
    request_ids = {r1.json()["request_id"], r2.json()["request_id"]}
    assert len(request_ids) == 1   # 같은 request_id — 중복 주문이 아니라 같은 주문을 돌려받음

    after = _request_count_for_visit(k, visit)
    assert after == before + 1   # 화면(내 공동구매 내역)에도 이 방문의 주문이 정확히 1건만 늘어야 한다
