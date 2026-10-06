# ============================================================
# 장터 주문 — 명세서 v15 5.9 MKT
#   POST  /api/market/requests               요청 확정 (cart_id 방식)     API-MKT-04 (MVP-12)
#   GET   /api/me/market-requests            내 요청 보기 (방문일별)      API-MKT-05 (MVP-13)
#   PATCH /api/market/request-items/{id}     요청 품목 변경·취소          API-MKT-06
# 모두 본인 확인이 끝난 회원 세션(Authorization: Bearer + X-Kiosk-Key)이 필요하다.
# 확정 내용:
#  - 터치 경로는 cart_id, 음성 경로는 draft_id 를 보낸다. 둘 중 하나만 (둘 다 보내거나 둘 다 없으면 VALIDATION_FAILED)
#  - confirmed=true 가 없으면 CONFIRMATION_REQUIRED
#  - 같은 cart_id 가 다시 오면 새로 만들지 않고 처음 요청을 그대로 돌려준다 (request_key 불필요)
#  - 장바구니를 한 트랜잭션에서 요청으로 옮기고 품목마다 그 시점의 예상 단가를 남긴다. 장바구니는 비운다.
# ============================================================

import uuid
from datetime import date, datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, Query, Response
from pydantic import BaseModel
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.market import (
    ITEM_STATUS_LABELS,
    ExpectedTotalOut,
    open_visit_for,
    roll_carts_to_upcoming,
    StatusOut,
    amount,
    deadline_passed,
    total_of,
    upcoming_visit,
    visit_status,
)
from app.api.drafts import match_market_items
from app.core.db import get_session
from app.core.drafts import load_draft, save_draft
from app.core.errors import AppError, validation_failed
from app.core.kiosk import require_member
from app.core.time import now_kst, weekday_label
from app.models.mvp import (
    MarketCart,
    MarketCartItem,
    MarketProduct,
    MarketRequest,
    MarketRequestItem,
    MarketVisit,
)

router = APIRouter(tags=["market"])


class MarketRequestIn(BaseModel):
    cart_id: str | None = None    # 터치 경로
    draft_id: str | None = None   # 음성 경로
    confirmed: bool | None = None


class RequestItemOut(BaseModel):
    item_id: str
    item_version: int
    product_name: str | None      # 목록에 없는 물건이면 null (requested_name 을 본다)
    requested_name: str | None
    quantity: int
    package_unit: str | None
    expected_unit_price: int | None
    expected_amount: int | None
    status: StatusOut
    mart_note: str | None = None


class RequestVisitBrief(BaseModel):
    visit_id: str | None
    visit_date: date | None
    mart_name: str | None


class MarketRequestOut(BaseModel):
    market_request_id: str
    visit: RequestVisitBrief
    items: list[RequestItemOut]
    expected_total: ExpectedTotalOut
    requested_at: datetime
    sentences: list[str]
    # ↓ 이 API 를 먼저 쓰던 쪽 호환용
    request_id: str
    cart_id: str


class VisitGroupOut(BaseModel):
    visit_id: str | None
    mart_name: str | None
    visit_date: date | None
    status: StatusOut | None
    request_count: int                       # 이 방문일 주문 건수
    items: list[RequestItemOut]
    expected_total: ExpectedTotalOut


class MyMarketRequestsOut(BaseModel):
    total_request_count: int                 # 내 전체 주문 건수 (조회 조건과 상관없이 본인 요청 전체)
    visits: list[VisitGroupOut]


class RequestItemPatchIn(BaseModel):
    expected_version: int
    action: Literal["change_quantity", "cancel"]
    quantity: int | None = None
    confirmed: bool | None = None


class RequestItemPatchOut(BaseModel):
    item: RequestItemOut


# ── 도구 ─────────────────────────────────────────────────────
def _item_status(item: MarketRequestItem, visit: MarketVisit | None) -> StatusOut:
    """품목 상태. 신청 마감이 지나도 방문일 전이면 요청 접수를 유지한다.
    방문일이 지난 뒤에만 마트 전달로 보여 준다."""
    code = item.item_status
    if code == "REQUESTED" and visit and visit.visit_date < now_kst().date():
        code = "SENT"
    return StatusOut(code=code, label=ITEM_STATUS_LABELS.get(code, code))


def _item_out(item: MarketRequestItem, visit: MarketVisit | None) -> RequestItemOut:
    return RequestItemOut(
        item_id=item.request_item_id, item_version=item.item_version,
        product_name=item.product_name, requested_name=item.requested_name,
        quantity=item.quantity, package_unit=item.unit_note,
        expected_unit_price=item.unit_price_hint,
        expected_amount=amount(item.unit_price_hint, item.quantity),
        status=_item_status(item, visit), mart_note=item.mart_note)


def _total(items: list[RequestItemOut]) -> ExpectedTotalOut:
    """취소·품절된 품목은 예상 가격 합계에서 뺀다."""
    live = [i for i in items if i.status.code not in ("CANCELLED", "OUT_OF_STOCK")]
    return total_of([(i.expected_unit_price, i.quantity) for i in live])


async def _items_of(db: AsyncSession, request_id: str) -> list[MarketRequestItem]:
    return (await db.execute(
        select(MarketRequestItem).where(MarketRequestItem.request_id == request_id)
        .order_by(MarketRequestItem.request_item_id))).scalars().all()


async def _request_out(db: AsyncSession, req: MarketRequest) -> MarketRequestOut:
    visit = await db.get(MarketVisit, req.visit_id) if req.visit_id else None
    items = [_item_out(i, visit) for i in await _items_of(db, req.request_id)]
    when = weekday_label(visit.visit_date) if visit else "다음"
    return MarketRequestOut(
        market_request_id=req.request_id,
        visit=RequestVisitBrief(visit_id=req.visit_id,
                                visit_date=visit.visit_date if visit else None,
                                mart_name=visit.mart_name if visit else None),
        items=items, expected_total=_total(items), requested_at=req.submitted_at,
        sentences=[f"{when} 트럭에 요청했어요."],
        request_id=req.request_id, cart_id=req.cart_id)


# ── 요청 확정 (MVP-12) ────────────────────────────────────────
@router.post("/market/requests", response_model=MarketRequestOut, status_code=201,
             summary="API-MKT-04 요청 확정 (장바구니를 요청으로)")
async def submit_market_request(data: MarketRequestIn, response: Response,
                                member: dict = Depends(require_member),
                                db: AsyncSession = Depends(get_session)):
    member_id = member["member_id"]

    # cart_id / draft_id 중 정확히 하나, 그리고 확인(confirmed=true)
    if bool(data.cart_id) == bool(data.draft_id):
        raise validation_failed([{"field": "cart_id",
                                  "reason": "exactly_one_of_cart_id_or_draft_id"}])
    if data.confirmed is not True:
        raise AppError("CONFIRMATION_REQUIRED", 400, "confirmed 가 없음", "reprompt",
                       ["확인해 주세요."])

    draft = None
    if data.draft_id:
        # ── 음성 경로: 초안을 확인한 뒤 저장한다. 초안 내용을 장바구니로 옮겨 같은 방식으로 요청을 만든다 ──
        draft = await load_draft(member["session_id"], data.draft_id)
        if draft is None or draft["type"] != "market_request":
            raise AppError("RESOURCE_NOT_FOUND", 404, "초안이 만료되었거나 없음", "retry",
                           ["처음부터 다시 말씀해 주세요."])
        if draft["status"] == "submitted":
            # 같은 draft_id 로 다시 확정해도 처음 결과를 돌려준다
            existing = await db.get(MarketRequest, draft["result"]["id"])
            response.status_code = 200
            return await _request_out(db, existing)
        lines = await match_market_items(db, draft["items"])
        if not lines or any(l["match"] not in ("matched", "free_text") for l in lines):
            raise AppError("DRAFT_INCOMPLETE", 422, "모호한 품목이 남아 있음", "reprompt",
                           ["빠진 내용이 있어요."])
        # 확인하는 사이 마감되었으면 ORDER_DEADLINE_PASSED
        visit = await open_visit_for(db, draft.get("visit_id"), member["village_id"])
        now0 = datetime.now(timezone.utc)
        cart = MarketCart(cart_id=f"cart_{uuid.uuid4().hex[:8]}", member_id=member_id,
                          visit_id=visit.visit_id, created_at=now0, updated_at=now0)
        db.add(cart)
        await db.flush()
        for l in lines:
            db.add(MarketCartItem(
                cart_item_id=f"cart_item_{uuid.uuid4().hex[:8]}", cart_id=cart.cart_id,
                product_id=l["product"]["product_id"] if l["match"] == "matched" else None,
                requested_name=l["requested_name"] if l["match"] == "free_text" else None,
                quantity=l["quantity"], unit_note=l.get("package_unit"),
                memo=draft.get("memo"), added_at=now0))
        await db.flush()
    else:
        # ── 터치 경로: 장바구니를 요청으로 옮긴다 ──
        cart = await db.get(MarketCart, data.cart_id, with_for_update=True)
        if cart is None:
            raise AppError("RESOURCE_NOT_FOUND", 404, "장바구니를 찾을 수 없음", "retry",
                           ["장바구니가 없어요."])
        if cart.member_id != member_id:
            raise AppError("OWNER_MISMATCH", 403, "다른 사람의 장바구니", "none",
                           ["내 장바구니가 아니에요."])

        # 같은 cart_id 가 다시 오면 처음 만든 요청을 그대로 돌려준다
        if cart.submitted_request_id:
            existing = await db.get(MarketRequest, cart.submitted_request_id)
            response.status_code = 200
            return await _request_out(db, existing)

        # 마감으로 막아 둔 장바구니는 다음 방문 주문에 다시 연다.
        if cart.expires_at and cart.expires_at < datetime.now(timezone.utc):
            cart.expires_at = None

        # 방문일이 지났거나 다른 방문에 남은 줄은 다음 방문 장바구니로 합친 뒤 그 방문으로 주문한다.
        survivor = await roll_carts_to_upcoming(db, member_id, member["village_id"])
        if survivor is not None:
            cart = await db.get(MarketCart, survivor.cart_id, with_for_update=True) or survivor

    items = (await db.execute(
        select(MarketCartItem).where(MarketCartItem.cart_id == cart.cart_id)
        .order_by(MarketCartItem.added_at))).scalars().all()
    if not items:
        raise validation_failed([{"field": "cart_id", "reason": "empty_cart"}], "빈 장바구니")

    visit = await db.get(MarketVisit, cart.visit_id) if cart.visit_id else None
    if visit is None or visit.visit_date < now_kst().date() or visit.visit_status != "OPEN":
        visit = await upcoming_visit(db, member["village_id"])
        if visit is None:
            raise AppError("VISIT_NOT_OPEN", 409, "요청을 받지 않는 방문 일정", "reprompt",
                           ["지금은 요청을 받지 않는 방문 일정이에요."])
        cart.visit_id = visit.visit_id
    # 신청 마감이 지나도 방문일 전이면 그 방문 내역으로 주문을 받는다.

    # 장바구니 내용을 요청으로 옮기고, 품목마다 그 시점의 예상 단가를 남긴다
    now = datetime.now(timezone.utc)
    request = MarketRequest(
        request_id=f"mreq_{uuid.uuid4().hex[:10]}", member_id=member_id,
        visit_id=cart.visit_id, cart_id=cart.cart_id,
        request_status="SUBMITTED", submitted_at=now)
    db.add(request)
    await db.flush()
    for item in items:
        product = await db.get(MarketProduct, item.product_id) if item.product_id else None
        db.add(MarketRequestItem(
            request_item_id=f"mreqi_{uuid.uuid4().hex[:10]}", request_id=request.request_id,
            product_id=item.product_id,
            product_name=product.product_name if product else None,
            requested_name=item.requested_name, quantity=item.quantity,
            unit_note=item.unit_note, memo=item.memo,
            unit_price_hint=product.price_hint if product else None,
            item_status="REQUESTED", item_version=1))

    # 요청 번호를 장바구니에 남기고 장바구니를 닫는다. 줄은 지우지 않는다(닫힌 장바구니는 열린 장바구니 조회에
    # 나오지 않고, 그 줄을 고치려 하면 ALREADY_PROCESSED 로 알려 준다). 다음에 담으면 새 장바구니가 생긴다.
    cart.submitted_request_id = request.request_id
    cart.updated_at = now
    await db.commit()

    if draft is not None:
        draft["status"] = "submitted"
        draft["result"] = {"type": "market_request", "id": request.request_id,
                           "status": "SUBMITTED", "created_at": now.isoformat()}
        await save_draft(member["session_id"], draft, int(member.get("ttl_sec") or 600))
    return await _request_out(db, request)


# ── 내 요청 보기 (MVP-13) ─────────────────────────────────────
@router.get("/me/market-requests", response_model=MyMarketRequestsOut,
            summary="API-MKT-05 내 요청 보기 (방문일별)")
async def my_market_requests(visit_id: str | None = None,
                             limit: int = Query(default=4, ge=1, le=20),
                             member: dict = Depends(require_member),
                             db: AsyncSession = Depends(get_session)):
    requests = (await db.execute(
        select(MarketRequest).where(MarketRequest.member_id == member["member_id"])
        .order_by(MarketRequest.submitted_at.desc()))).scalars().all()
    total = len(requests)   # 조회 조건과 상관없이 본인 요청 전체

    visits = {v.visit_id: v for v in (await db.execute(select(MarketVisit))).scalars().all()}
    groups: dict[str | None, list[MarketRequest]] = {}
    for req in requests:
        if visit_id and req.visit_id != visit_id:
            continue
        groups.setdefault(req.visit_id, []).append(req)

    def sort_key(vid):
        v = visits.get(vid)
        return v.visit_date if v else date.min

    bundled: dict[str | None, list[RequestItemOut]] = {}
    counts: dict[str | None, int] = {}
    for vid, reqs in groups.items():
        v = visits.get(vid)
        bundled[vid] = []
        for req in reqs:
            bundled[vid] += [_item_out(i, v) for i in await _items_of(db, req.request_id)]
        counts[vid] = len(reqs)

    # 방문일이 지난 뒤 남은 장바구니는 다음 방문에 합치지 않고, 그 방문의 기록으로 보여 준다.
    today = now_kst().date()
    open_carts = (await db.execute(
        select(MarketCart).where(MarketCart.member_id == member["member_id"],
                                 MarketCart.submitted_request_id.is_(None)))).scalars().all()
    for cart in open_carts:
        visit = visits.get(cart.visit_id)
        if visit is None or visit.visit_date >= today:
            continue
        if visit_id and cart.visit_id != visit_id:
            continue
        cart_items = (await db.execute(
            select(MarketCartItem).where(MarketCartItem.cart_id == cart.cart_id)
            .order_by(MarketCartItem.added_at))).scalars().all()
        if not cart_items:
            continue
        rows = bundled.setdefault(cart.visit_id, [])
        for item in cart_items:
            product = await db.get(MarketProduct, item.product_id) if item.product_id else None
            unit = product.price_hint if product else None
            rows.append(RequestItemOut(
                item_id=item.cart_item_id, item_version=1,
                product_name=product.product_name if product else None,
                requested_name=item.requested_name, quantity=item.quantity,
                package_unit=item.unit_note,
                expected_unit_price=unit, expected_amount=amount(unit, item.quantity),
                status=StatusOut(code="REQUESTED", label="요청 접수")))
        counts[cart.visit_id] = counts.get(cart.visit_id, 0)

    result = []
    for vid in sorted(bundled, key=sort_key, reverse=True)[:limit]:   # 최근 방문일부터
        v = visits.get(vid)
        items = bundled[vid]
        result.append(VisitGroupOut(
            visit_id=vid, mart_name=v.mart_name if v else None,
            visit_date=v.visit_date if v else None,
            status=visit_status(v) if v else None,
            request_count=counts.get(vid, 0), items=items, expected_total=_total(items)))
    return MyMarketRequestsOut(total_request_count=total, visits=result)


# ── 요청 품목 변경·취소 (API-MKT-06) ───────────────────────────
@router.patch("/market/request-items/{item_id}", response_model=RequestItemPatchOut,
              summary="API-MKT-06 요청 품목 수량 변경·취소")
async def patch_request_item(item_id: str, data: RequestItemPatchIn,
                             member: dict = Depends(require_member),
                             db: AsyncSession = Depends(get_session)):
    item = await db.get(MarketRequestItem, item_id, with_for_update=True)
    req = await db.get(MarketRequest, item.request_id) if item else None
    if item is None or req is None:
        raise AppError("RESOURCE_NOT_FOUND", 404, "요청 품목을 찾을 수 없음", "retry",
                       ["찾는 내용이 없어요."])
    if req.member_id != member["member_id"]:
        raise AppError("OWNER_MISMATCH", 403, "타인 품목", "none", ["내 주문만 바꿀 수 있어요."])
    if data.confirmed is not True:
        raise AppError("CONFIRMATION_REQUIRED", 400, "재확인 없음", "reprompt", ["확인해 주세요."])

    visit = await db.get(MarketVisit, req.visit_id) if req.visit_id else None
    # 방문일이 지난 뒤에만 수량 변경·취소를 막는다. 신청 마감만 지난 방문은 아직 고칠 수 있다.
    if visit and visit.visit_date < now_kst().date():
        raise deadline_passed()
    if item.item_status != "REQUESTED":
        raise AppError("ALREADY_PROCESSED", 409, "이미 처리된 품목", "none",
                       ["이미 처리된 품목이에요."])
    if data.expected_version != item.item_version:
        raise AppError("VERSION_CONFLICT", 409, "품목 정보가 변경됨", "reprompt",
                       ["주문 내용이 바뀌었어요."], latest_version=item.item_version)

    if data.action == "cancel":
        item.item_status = "CANCELLED"
    else:
        if data.quantity is None or data.quantity < 1:
            raise validation_failed([{"field": "quantity", "reason": "invalid"}])
        item.quantity = data.quantity
    item.item_version += 1
    await db.commit()
    return RequestItemPatchOut(item=_item_out(item, visit))
