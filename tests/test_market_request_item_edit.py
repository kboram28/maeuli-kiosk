"""API-MKT-06 PUT 품목 수정 — READY(마트가 마감 전 미리 준비 완료 처리)도 마감 전이면 계속 고칠 수 있어야 한다.
[백엔드 수정] 261102 — 프론트 요청(frontend_ver2 5850f49): item_status != REQUESTED면 전부 막던 걸,
진짜 끝난 상태(CANCELLED·OUT_OF_STOCK·RECEIVED·NOT_RECEIVED)만 막도록 고침.
[백엔드 수정] 261102 — AI-T-015 시험 중 감사 로그 공백 발견: 이 PATCH가 audit_log를 전혀 안 남겼음. 추가.
"""
import uuid

from sqlalchemy import select

from app.models.mvp import AuditLog, MarketRequestItem
from tests.conftest import PARK, db_run, member_id


def _visit_and_product(k):
    visit = k.get("/market/visits").json()["visits"][0]["visit_id"]
    product = k.get("/market/products").json()["products"][0]["product_id"]
    return visit, product


def _order_one_item(k):
    visit, product = _visit_and_product(k)
    cart = k.post("/market/cart/items", json={"visit_id": visit, "product_id": product, "quantity": 1}).json()
    order = k.post("/market/requests", json={"cart_id": cart["cart_id"], "confirmed": True})
    assert order.status_code == 201, order.text
    return order.json()["items"][0]["item_id"]


def _set_status(item_id, status):
    async def f(s):
        row = await s.get(MarketRequestItem, item_id)
        row.item_status = status
        await s.commit()
    db_run(f)


def _cancel(k, item_id, version):
    return k.patch(f"/market/request-items/{item_id}",
                   json={"expected_version": version, "action": "cancel", "confirmed": True})


def test_ready_item_can_still_be_cancelled_before_deadline(kiosk):
    k = kiosk(PARK)
    item_id = _order_one_item(k)
    _set_status(item_id, "READY")   # 마트가 마감 전에 미리 준비 완료로 처리한 상황
    r = _cancel(k, item_id, version=1)
    assert r.status_code == 200, r.text
    assert r.json()["item"]["status"]["code"] == "CANCELLED"


def test_sent_item_can_still_have_quantity_changed_before_deadline(kiosk):
    k = kiosk(PARK)
    item_id = _order_one_item(k)
    _set_status(item_id, "SENT")
    r = k.patch(f"/market/request-items/{item_id}",
                json={"expected_version": 1, "action": "change_quantity", "quantity": 3, "confirmed": True})
    assert r.status_code == 200, r.text
    assert r.json()["item"]["quantity"] == 3


def test_out_of_stock_item_is_already_processed(kiosk):
    k = kiosk(PARK)
    item_id = _order_one_item(k)
    _set_status(item_id, "OUT_OF_STOCK")
    r = _cancel(k, item_id, version=1)
    assert r.status_code == 409 and r.json()["error_code"] == "ALREADY_PROCESSED"


def test_received_item_is_already_processed(kiosk):
    k = kiosk(PARK)
    item_id = _order_one_item(k)
    _set_status(item_id, "RECEIVED")
    r = _cancel(k, item_id, version=1)
    assert r.status_code == 409 and r.json()["error_code"] == "ALREADY_PROCESSED"


def test_cancel_is_audited_with_before_after_detail(kiosk):
    mid = member_id(PARK)
    k = kiosk(PARK)
    item_id = _order_one_item(k)
    r = _cancel(k, item_id, version=1)
    assert r.status_code == 200, r.text

    async def last_audit(s):
        rows = (await s.execute(
            select(AuditLog).where(AuditLog.target_type == "market_request_item",
                                   AuditLog.target_id == item_id,
                                   AuditLog.member_id == uuid.UUID(mid))
            .order_by(AuditLog.occurred_at.desc()))).scalars().all()
        return rows[0] if rows else None

    row = db_run(last_audit)
    assert row is not None and row.result == "SUCCESS"
    assert "REQUESTED" in row.detail and "CANCELLED" in row.detail
