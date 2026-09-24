# ============================================================
# 장터 주문 제출 / 내 주문 내역
#   POST /api/market/requests        장바구니를 주문으로 확정 (cart_id 방식)
#   GET  /api/me/market-requests     내 주문 내역 (방문일별로 묶음, 최근 방문일부터)
# 둘 다 본인 확인이 끝난 회원 세션(Authorization: Bearer)이 필요하다.
# 명세 확정 내용:
#  - 터치 경로는 cart_id, 음성 경로는 draft_id 를 보낸다. 둘 다 보내거나 둘 다 없으면 VALIDATION_FAILED
#  - 같은 cart_id 가 다시 오면 새로 만들지 않고 처음 주문을 그대로 돌려준다 (request_key 불필요)
#  - 주문에는 품목마다 그 시점의 예상 단가를 남기고, 장바구니는 비운다
# ============================================================

import uuid
from datetime import date, datetime, timezone

from fastapi import APIRouter, Depends, Response
from pydantic import BaseModel
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_session
from app.core.errors import AppError, validation_failed
from app.core.kiosk import require_member
from app.core.time import to_kst_iso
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
    confirmed: bool = False


class RequestItemOut(BaseModel):
    product_id: str | None
    product_name: str | None
    requested_name: str | None
    quantity: int
    unit_note: str | None
    memo: str | None
    unit_price_hint: int | None


class MarketRequestOut(BaseModel):
    request_id: str
    cart_id: str
    visit_id: str | None
    request_status: str
    submitted_at: str
    items: list[RequestItemOut]
    estimated_total: int          # 예상 단가 x 수량의 합 (단가를 모르는 품목은 제외)


class VisitGroupOut(BaseModel):
    visit_id: str | None
    visit_date: date | None
    mart_id: str | None
    mart_name: str | None         # 마트 정보 테이블이 아직 없어 null (생기면 채움)
    request_count: int
    requests: list[MarketRequestOut]


class MyMarketRequestsOut(BaseModel):
    total_count: int              # 전체 주문 건수
    visits: list[VisitGroupOut]


def _owner_mismatch() -> AppError:
    return AppError("OWNER_MISMATCH", 403, "다른 사람의 장바구니", "none",
                    ["내 장바구니가 아니에요."])


async def _to_out(db: AsyncSession, req: MarketRequest) -> MarketRequestOut:
    items = (await db.execute(
        select(MarketRequestItem).where(MarketRequestItem.request_id == req.request_id)
        .order_by(MarketRequestItem.request_item_id))).scalars().all()
    total = sum((i.unit_price_hint or 0) * i.quantity for i in items)
    return MarketRequestOut(
        request_id=req.request_id, cart_id=req.cart_id, visit_id=req.visit_id,
        request_status=req.request_status, submitted_at=to_kst_iso(req.submitted_at),
        items=[RequestItemOut.model_validate(i, from_attributes=True) for i in items],
        estimated_total=total)


@router.post("/market/requests", response_model=MarketRequestOut, status_code=201,
             summary="장터 주문 제출 (장바구니를 주문으로 확정)")
async def submit_market_request(data: MarketRequestIn, response: Response,
                                member: dict = Depends(require_member),
                                db: AsyncSession = Depends(get_session)):
    member_id = member["member_id"]

    # 1) 입력 검사: cart_id / draft_id 중 정확히 하나, 그리고 확정(confirmed=true)
    errors = []
    if bool(data.cart_id) == bool(data.draft_id):
        errors.append({"field": "cart_id", "reason": "exactly_one_of_cart_id_or_draft_id"})
    if not data.confirmed:
        errors.append({"field": "confirmed", "reason": "must_be_true"})
    if errors:
        raise validation_failed(errors)

    # 음성 경로의 초안(draft) 기능은 아직 없다 → 없는 초안으로 처리
    if data.draft_id:
        raise AppError("RESOURCE_NOT_FOUND", 404, "초안을 찾을 수 없음(초안 기능 미구현)",
                       "retry", ["찾는 내용이 없어요."])

    # 2) 장바구니 확인: 없음 / 남의 것 / 만료
    cart = await db.get(MarketCart, data.cart_id, with_for_update=True)
    if cart is None:
        raise AppError("RESOURCE_NOT_FOUND", 404, "장바구니를 찾을 수 없음", "retry",
                       ["장바구니가 없어요."])
    if cart.member_id != member_id:
        raise _owner_mismatch()

    # 3) 중복 방지: 이미 주문이 된 장바구니면 처음 주문을 그대로 돌려준다
    if cart.submitted_request_id:
        existing = await db.get(MarketRequest, cart.submitted_request_id)
        response.status_code = 200
        return await _to_out(db, existing)

    if cart.expires_at and cart.expires_at < datetime.now(timezone.utc):
        raise AppError("RESOURCE_NOT_FOUND", 404, "장바구니가 만료됨", "retry",
                       ["장바구니가 없어요."])

    items = (await db.execute(
        select(MarketCartItem).where(MarketCartItem.cart_id == cart.cart_id)
        .order_by(MarketCartItem.added_at))).scalars().all()
    if not items:
        raise validation_failed([{"field": "cart_id", "reason": "empty_cart"}],
                                "빈 장바구니")

    # 4) 주문 마감 확인
    if cart.visit_id:
        visit = await db.get(MarketVisit, cart.visit_id)
        if visit and visit.order_deadline_at < datetime.now(timezone.utc):
            raise AppError("ORDER_DEADLINE_PASSED", 409, "주문 마감 시간이 지남", "none",
                           ["주문 마감이 지났어요."])

    # 5) 저장: 장바구니 내용을 주문으로 옮기고(품목마다 그 시점의 예상 단가 기록), 장바구니는 비운다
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
            request_item_id=f"mreqi_{uuid.uuid4().hex[:10]}",
            request_id=request.request_id, product_id=item.product_id,
            product_name=product.product_name if product else None,
            requested_name=item.requested_name, quantity=item.quantity,
            unit_note=item.unit_note, memo=item.memo,
            unit_price_hint=product.price_hint if product else None))

    cart.submitted_request_id = request.request_id
    cart.updated_at = now
    await db.execute(delete(MarketCartItem).where(MarketCartItem.cart_id == cart.cart_id))
    await db.commit()
    return await _to_out(db, request)


@router.get("/me/market-requests", response_model=MyMarketRequestsOut,
            summary="내 장터 주문 내역 (방문일별)")
async def my_market_requests(member: dict = Depends(require_member),
                             db: AsyncSession = Depends(get_session)):
    requests = (await db.execute(
        select(MarketRequest).where(MarketRequest.member_id == member["member_id"])
        .order_by(MarketRequest.submitted_at.desc()))).scalars().all()

    visits = {v.visit_id: v for v in (await db.execute(select(MarketVisit))).scalars().all()}

    groups: dict[str | None, list[MarketRequestOut]] = {}
    for req in requests:
        groups.setdefault(req.visit_id, []).append(await _to_out(db, req))

    def sort_key(visit_id):
        v = visits.get(visit_id)
        return v.visit_date if v else date.min

    result = []
    for visit_id in sorted(groups, key=sort_key, reverse=True):   # 최근 방문일부터
        v = visits.get(visit_id)
        result.append(VisitGroupOut(
            visit_id=visit_id, visit_date=v.visit_date if v else None,
            mart_id=v.mart_id if v else None, mart_name=None,
            request_count=len(groups[visit_id]), requests=groups[visit_id]))

    return MyMarketRequestsOut(total_count=len(requests), visits=result)
