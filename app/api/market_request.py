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
    StatusOut,
    amount,
    deadline_passed,
    total_of,
    visit_status,
)
from app.api.drafts import match_market_items
from app.core.audit import write_audit
from app.core.db import get_session
from app.core.drafts import load_draft, save_draft
from app.core.errors import AppError, validation_failed
from app.core.input_limits import MAX_ITEM_QUANTITY  # [백엔드 추가] 261222 — 보안 점검 4
from app.core.kiosk import require_member
from app.core.time import to_kst_iso, weekday_label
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
    item_id: str  # 주문 내역 한 줄 (예: "11/02에 계란 2개 주문함")
    item_version: int
    product_id: str | None = None  # [AI 추가] 261105 상품 목록의 상품 (예: "계란"). 별도 물품이면 null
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
    # [백엔드 추가] 261109 — FE 요청(신청내역 맨 위 줄: 받는 날·곳·시간)
    arrival_time_text: str | None = None
    pickup_place: str | None = None
    order_deadline_at: str | None = None  # [백엔드 수정] 261110 — FE 요청: 관리자 API처럼 KST ISO(+09:00)로 통일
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
    """품목 상태. 요청 접수(REQUESTED) 상태에서 요청 마감 시각이 지나면 마트 전달(SENT)."""
    code = item.item_status
    if code == "REQUESTED" and visit and visit.order_deadline_at < datetime.now(timezone.utc):
        code = "SENT"
    return StatusOut(code=code, label=ITEM_STATUS_LABELS.get(code, code))


def _item_out(item: MarketRequestItem, visit: MarketVisit | None) -> RequestItemOut:
    return RequestItemOut(
        item_id=item.request_item_id, 
        item_version=item.item_version,
        product_id=item.product_id,  # [AI 추가] 261105
        product_name=item.product_name, 
        requested_name=item.requested_name,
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

        if cart.expires_at and cart.expires_at < datetime.now(timezone.utc):
            raise AppError("RESOURCE_NOT_FOUND", 404, "장바구니가 만료됨", "retry",
                           ["장바구니가 없어요."])

    items = (await db.execute(
        select(MarketCartItem).where(MarketCartItem.cart_id == cart.cart_id)
        .order_by(MarketCartItem.added_at))).scalars().all()
    if not items:
        raise validation_failed([{"field": "cart_id", "reason": "empty_cart"}], "빈 장바구니")

    visit = await db.get(MarketVisit, cart.visit_id) if cart.visit_id else None
    if visit:
        if visit.visit_status != "OPEN":
            raise AppError("VISIT_NOT_OPEN", 409, "요청을 받지 않는 방문 일정", "reprompt",
                           ["지금은 요청을 받지 않는 방문 일정이에요."])
        if visit.order_deadline_at < datetime.now(timezone.utc):
            raise deadline_passed()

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

    result = []
    for vid in sorted(groups, key=sort_key, reverse=True)[:limit]:   # 최근 방문일부터
        v = visits.get(vid)
        items: list[RequestItemOut] = []
        for req in groups[vid]:
            items += [_item_out(i, v) for i in await _items_of(db, req.request_id)]
        result.append(VisitGroupOut(
            visit_id=vid, mart_name=v.mart_name if v else None,
            visit_date=v.visit_date if v else None,
            arrival_time_text=v.arrival_time_text if v else None,
            pickup_place=v.pickup_place if v else None,
            order_deadline_at=to_kst_iso(v.order_deadline_at) if v else None,
            status=visit_status(v) if v else None,
            request_count=len(groups[vid]), items=items, expected_total=_total(items)))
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
    # 요청 마감 뒤에는 키오스크에서 수량 변경·취소를 받지 않는다 (방문일에 마트 직원에게)
    if visit and visit.order_deadline_at < datetime.now(timezone.utc):
        raise deadline_passed()
    # [백엔드 수정] 261102 — 프론트 요청(frontend_ver2 5850f49, 잘못 들어가 되돌려짐):
    # 마감 전에 마트가 품목을 먼저 READY로 처리해도, 화면은 고칠 수 있는 것처럼 보이는데
    # 서버가 거절해 숫자가 도로 돌아갔다. 마감은 바로 위에서 이미 막으므로, 여기서는
    # 진짜 끝난 상태(취소·품절·수령 기록)만 막는다 — REQUESTED·SENT·READY는 마감 전이면 계속 고칠 수 있음.
    if item.item_status in ("CANCELLED", "OUT_OF_STOCK", "RECEIVED", "NOT_RECEIVED"):
        raise AppError("ALREADY_PROCESSED", 409, "이미 처리된 품목", "none",
                       ["이미 처리된 품목이에요."])
    if data.expected_version != item.item_version:
        raise AppError("VERSION_CONFLICT", 409, "품목 정보가 변경됨", "reprompt",
                       ["주문 내용이 바뀌었어요."], latest_version=item.item_version)

    # [백엔드 추가] 261102 — AI-T-015 시험 중 발견: 이 엔드포인트가 audit_log를 전혀 안 남겨서
    # "누가 언제 무엇을 취소·변경했는지" 서버 access 로그로만 겨우 재구성해야 했다. 저장 전에
    # 이전 상태를 기억해 뒀다가 감사 로그에 이전 값 → 새 값을 남긴다.
    old_status, old_quantity = item.item_status, item.quantity
    if data.action == "cancel":
        item.item_status = "CANCELLED"
    else:
        if data.quantity is None or not 1 <= data.quantity <= MAX_ITEM_QUANTITY:  # [백엔드 수정] 261222 — 보안 점검 4: 상한 추가
            raise validation_failed([{"field": "quantity", "reason": "invalid"}])
        item.quantity = data.quantity
    item.item_version += 1
    change_detail = (f"{old_status}(수량 {old_quantity}) → {item.item_status}(수량 {item.quantity})")
    write_audit(db, stage="SAVE", actor_type="MEMBER", result="SUCCESS",
                session_id=uuid.UUID(member["session_id"]), member_id=uuid.UUID(member["member_id"]),
                target_type="market_request_item", target_id=item_id, detail=change_detail)
    await db.commit()
    return RequestItemPatchOut(item=_item_out(item, visit))
