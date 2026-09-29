"""T6 · T7 · T8 — 대기 화면 집계, 장바구니 비우기, 재주문."""
import uuid
from datetime import datetime, timedelta, timezone

from sqlalchemy import delete, select

from app.models import Village
from app.models.mvp import Notice, NoticeTargetVillage, NoticeVersion
from tests.conftest import KIOSK, PARK, db_run


# ── T6 대기 화면 ─────────────────────────────────────────
def _count_all(k, path):
    total, cursor = 0, None
    while True:
        params = {"limit": 20, **({"cursor": cursor} if cursor else {})}
        body = k.get(path, params=params).json()
        total += len(body["items"])
        cursor = body.get("next_cursor")
        if not cursor:
            return total


def test_idle_counts_match_list_apis(client, kiosk):
    idle = client.get("/idle-panel", headers=KIOSK).json()
    k = kiosk(None)
    assert idle["notice_count"] == _count_all(k, "/notices")
    assert idle["welfare_program_count"] == _count_all(k, "/welfare-programs")
    assert "member" not in str(idle) and "birth" not in str(idle)              # 개인 정보 없음


def test_idle_does_not_count_other_village_or_future_notices(client):
    before = client.get("/idle-panel", headers=KIOSK).json()["notice_count"]
    made: list[uuid.UUID] = []
    other_village = uuid.uuid4()

    async def add(s):
        home = (await s.execute(select(Village.village_id).order_by(Village.village_name))).scalars().first()
        s.add(Village(village_id=other_village, village_name="다른마을(테스트)",
                      sigungu_code="99999", eupmyeon_code="99999", is_virtual=True))
        await s.flush()
        for target, start in ((other_village, datetime.now(timezone.utc) - timedelta(days=1)),   # 다른 마을
                              (home, datetime.now(timezone.utc) + timedelta(days=5))):           # 게시 시작 전
            n = Notice(notice_id=uuid.uuid4(), provider_org="테스트", status="PUBLISHED")
            s.add(n)
            await s.flush()
            s.add(NoticeVersion(notice_version_id=uuid.uuid4(), notice_id=n.notice_id, version_no=1,
                                category_code="NOTICE", title="테스트 공지", publish_start=start))
            s.add(NoticeTargetVillage(notice_id=n.notice_id, village_id=target))
            made.append(n.notice_id)
        await s.commit()
    db_run(add)
    try:
        assert client.get("/idle-panel", headers=KIOSK).json()["notice_count"] == before
    finally:
        async def clean(s):
            for nid in made:
                await s.execute(delete(NoticeTargetVillage).where(NoticeTargetVillage.notice_id == nid))
                await s.execute(delete(NoticeVersion).where(NoticeVersion.notice_id == nid))
                await s.execute(delete(Notice).where(Notice.notice_id == nid))
            await s.execute(delete(Village).where(Village.village_id == other_village))
            await s.commit()
        db_run(clean)


# ── T7 장바구니 비우기 ────────────────────────────────────
def _visit_and_product(k):
    visit = k.get("/market/visits").json()["visits"][0]["visit_id"]
    product = k.get("/market/products").json()["products"][0]["product_id"]
    return visit, product


def _cleanup_orders(k):
    for v in k.get("/me/market-requests").json()["visits"]:
        for i in v["items"]:
            if i["status"]["code"] == "REQUESTED":
                k.patch(f"/market/request-items/{i['item_id']}",
                        json={"expected_version": i["item_version"], "action": "cancel", "confirmed": True})


def test_clear_cart_is_idempotent_and_keeps_cart(kiosk):
    k = kiosk(PARK)
    _cleanup_orders(k)  # [백엔드 수정] 공유 서버에 이전 실행이 남긴 REQUESTED 품목이 있으면 뒤 단언이 흔들려서 먼저 비움
    visit, product = _visit_and_product(k)
    k.delete("/market/cart", params={"visit_id": visit})
    empty = k.delete("/market/cart", params={"visit_id": visit})               # 장바구니가 없어도 200
    assert empty.status_code == 200 and empty.json()["items"] == []
    # [백엔드 수정] visit_id를 안 보내면 서버가 "가장 가까운 OPEN 방문"으로 알아서 고르는데,
    # 그게 _visit_and_product가 돌려준 visit과 다를 수 있어(방문 일정이 여럿인 지금 서버) 명시해서 맞춘다.
    cart_id = k.post("/market/cart/items", json={"visit_id": visit, "product_id": product, "quantity": 2}).json()["cart_id"]
    r1 = k.delete("/market/cart", params={"visit_id": visit})
    r2 = k.delete("/market/cart", params={"visit_id": visit})                  # 여러 번 보내도 같은 결과
    assert r1.status_code == r2.status_code == 200
    assert r1.json()["cart_id"] == r2.json()["cart_id"] == cart_id             # 장바구니 행은 남는다
    assert r1.json()["items"] == r2.json()["items"] == []
    assert k.get("/market/cart", params={"visit_id": visit}).json()["items"] == []


def test_clear_cart_leaves_ordered_cart_alone(kiosk):
    k = kiosk(PARK)
    visit, product = _visit_and_product(k)
    cart_id = k.post("/market/cart/items", json={"visit_id": visit, "product_id": product, "quantity": 1}).json()["cart_id"]
    order = k.post("/market/requests", json={"cart_id": cart_id, "confirmed": True})
    assert order.status_code == 201
    item_id = order.json()["items"][0]["item_id"]  # [백엔드 수정] 공유 서버에 마감 지나 못 지운 예전 품목이 섞여
    # 있어서, 전체를 다시 훑지 않고 방금 만든 주문 응답에 있는 이 품목만 짚어서 확인한다.
    k.delete("/market/cart", params={"visit_id": visit})                       # 닫힌 장바구니는 안 건드림
    items = [i for v in k.get("/me/market-requests").json()["visits"] for i in v["items"]
             if i["item_id"] == item_id]
    assert items and items[0]["status"]["code"] == "REQUESTED" and items[0]["quantity"] == 1
    _cleanup_orders(k)


def test_editing_ordered_cart_line_is_already_processed(kiosk):
    k = kiosk(PARK)
    _, product = _visit_and_product(k)
    added = k.post("/market/cart/items", json={"product_id": product, "quantity": 1}).json()
    k.post("/market/requests", json={"cart_id": added["cart_id"], "confirmed": True})
    r = k.patch(f"/market/cart/items/{added['cart_item_id']}", json={"quantity": 5})
    d = k.delete(f"/market/cart/items/{added['cart_item_id']}")
    assert r.status_code == d.status_code == 409
    assert r.json()["error_code"] == d.json()["error_code"] == "ALREADY_PROCESSED"
    _cleanup_orders(k)


# ── T8 재주문 ───────────────────────────────────────────
def test_reorder_same_visit_creates_new_cart(kiosk):
    k = kiosk(PARK)
    _, product = _visit_and_product(k)
    first = k.post("/market/cart/items", json={"product_id": product, "quantity": 1}).json()["cart_id"]
    o1 = k.post("/market/requests", json={"cart_id": first, "confirmed": True})
    second = k.post("/market/cart/items", json={"product_id": product, "quantity": 2}).json()["cart_id"]
    o2 = k.post("/market/requests", json={"cart_id": second, "confirmed": True})
    assert second != first                                                     # 새 cart_id
    assert o1.status_code == o2.status_code == 201                            # 두 번째 주문 성공
    assert o1.json()["market_request_id"] != o2.json()["market_request_id"]
    again = k.post("/market/requests", json={"cart_id": first, "confirmed": True})
    assert again.status_code == 200 and again.json()["market_request_id"] == o1.json()["market_request_id"]
    _cleanup_orders(k)
