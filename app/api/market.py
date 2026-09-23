# ============================================================
# [백엔드 연동 추가]
# 장터(이동장터) API — 모델(AI)의 app/ai/services/market_service.py 가 호출한다.
#   GET  /api/market/products    상품 목록
#   GET  /api/market/visits      방문 일정 목록
#   GET  /api/market/cart        회원 장바구니 조회 (없으면 cart=null, items=[])
#   POST /api/market/cart/items  장바구니에 상품 담기 (같은 상품이면 수량 증가)
# 상품·방문 일정 조회는 비회원도 볼 수 있고, 장바구니(조회/담기)는 본인 확인이 끝난 회원만 쓸 수 있다.
# 장바구니 주인은 요청의 member_id 가 아니라 세션의 회원으로 정한다.
# ============================================================

import uuid
from datetime import date, datetime, timezone

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_session
from app.core.errors import AppError
from app.core.kiosk import optional_session, require_member
from app.models.mvp import MarketCart, MarketCartItem, MarketProduct, MarketVisit


router = APIRouter(prefix="/market", tags=["market"])


class ProductOut(BaseModel):
    product_id: str
    mart_id: str | None
    product_name: str
    spec_capacity: str | None
    spec_package: str | None
    spec_count: str | None
    spec_note: str | None
    price_hint: int | None
    is_active: bool


class VisitOut(BaseModel):
    visit_id: str
    mart_id: str | None
    village_id: str | None
    visit_date: date
    arrival_time_text: str | None
    order_deadline_at: datetime
    visit_status: str
    cancel_reason: str | None


class CartOut(BaseModel):
    cart_id: str
    member_id: str
    visit_id: str | None
    expires_at: datetime | None
    submitted_request_id: str | None
    created_at: datetime
    updated_at: datetime


class CartItemOut(BaseModel):
    cart_item_id: str
    cart_id: str
    product_id: str | None
    requested_name: str | None
    quantity: int
    unit_note: str | None
    memo: str | None
    added_at: datetime


class CartWithItemsOut(BaseModel):
    cart: CartOut | None
    items: list[CartItemOut]


class CartItemIn(BaseModel):
    member_id: str | None = None   # 무시됨: 회원은 세션으로 정한다 (모델 호환용으로만 남김)
    visit_id: str | None = None
    # 상품 번호 또는 목록에 없는 물건의 직접 입력 이름 중 하나는 있어야 한다 (프론트 질문 E-29)
    product_id: str | None = None
    requested_name: str | None = None
    quantity: int
    unit_note: str | None = None
    memo: str | None = None


class CartItemAddedOut(BaseModel):
    success: bool
    cart_id: str
    cart_item_id: str
    quantity: int


@router.get("/products", response_model=list[ProductOut], summary="장터 상품 목록")
async def list_products(db: AsyncSession = Depends(get_session)):
    rows = (await db.execute(
        select(MarketProduct).where(MarketProduct.is_active.is_(True))
        .order_by(MarketProduct.product_id))).scalars().all()
    return [ProductOut.model_validate(r, from_attributes=True) for r in rows]


@router.get("/visits", response_model=list[VisitOut], summary="장터 방문 일정 목록")
async def list_visits(session: dict | None = Depends(optional_session),
                      db: AsyncSession = Depends(get_session)):
    stmt = select(MarketVisit).order_by(MarketVisit.visit_date)
    # 세션이 있으면 그 단말의 마을에 오는 일정만 보여준다 (다른 마을 일정이 섞이지 않게)
    if session:
        stmt = stmt.where(MarketVisit.village_id == session["village_id"])
    rows = (await db.execute(stmt)).scalars().all()
    return [VisitOut.model_validate(r, from_attributes=True) for r in rows]


async def _open_cart(db: AsyncSession, member_id: str,
                     visit_id: str | None = None, by_visit: bool = False):
    stmt = select(MarketCart).where(
        MarketCart.member_id == member_id,
        MarketCart.submitted_request_id.is_(None))
    if by_visit:
        stmt = stmt.where(MarketCart.visit_id == visit_id) if visit_id \
            else stmt.where(MarketCart.visit_id.is_(None))
    return (await db.execute(
        stmt.order_by(MarketCart.updated_at.desc()).limit(1))).scalar_one_or_none()


@router.get("/cart", response_model=CartWithItemsOut, summary="회원 장바구니 조회")
async def get_cart(member: dict = Depends(require_member),
                   db: AsyncSession = Depends(get_session)):
    cart = await _open_cart(db, member["member_id"])
    if cart is None:
        return CartWithItemsOut(cart=None, items=[])
    items = (await db.execute(
        select(MarketCartItem).where(MarketCartItem.cart_id == cart.cart_id)
        .order_by(MarketCartItem.added_at))).scalars().all()
    return CartWithItemsOut(
        cart=CartOut.model_validate(cart, from_attributes=True),
        items=[CartItemOut.model_validate(i, from_attributes=True) for i in items])


@router.post("/cart/items", response_model=CartItemAddedOut, status_code=201,
             summary="장바구니에 상품 담기")
async def add_cart_item(data: CartItemIn, member: dict = Depends(require_member),
                        db: AsyncSession = Depends(get_session)):
    member_id = member["member_id"]
    errors = []
    if data.quantity < 1:
        errors.append({"field": "quantity", "reason": "invalid"})
    if not data.product_id and not (data.requested_name or "").strip():
        errors.append({"field": "product_id", "reason": "missing"})
    if errors:
        raise AppError("VALIDATION_FAILED", 400, "필수값 누락 또는 형식 오류", "reprompt",
                       ["입력한 내용을 다시 확인해 주세요."], field_errors=errors)

    if data.product_id:
        product = await db.get(MarketProduct, data.product_id)
        if product is None or not product.is_active:
            raise AppError("RESOURCE_NOT_FOUND", 404, "상품을 찾을 수 없음", "retry",
                           ["찾는 상품이 없어요."])

    now = datetime.now(timezone.utc)
    cart = await _open_cart(db, member_id, data.visit_id, by_visit=True)
    if cart is None:
        cart = MarketCart(cart_id=f"cart_{uuid.uuid4().hex[:8]}",
                          member_id=member_id, visit_id=data.visit_id,
                          created_at=now, updated_at=now)
        db.add(cart)
        await db.flush()
    else:
        cart.updated_at = now

    # 같은 상품이 이미 담겨 있으면 수량 증가 (직접 입력 물건은 같은 이름이면 증가)
    same = select(MarketCartItem).where(MarketCartItem.cart_id == cart.cart_id)
    same = same.where(MarketCartItem.product_id == data.product_id) if data.product_id \
        else same.where(MarketCartItem.requested_name == data.requested_name.strip())
    item = (await db.execute(same.limit(1))).scalar_one_or_none()
    if item:
        item.quantity += data.quantity
    else:
        item = MarketCartItem(
            cart_item_id=f"cart_item_{uuid.uuid4().hex[:8]}", cart_id=cart.cart_id,
            product_id=data.product_id,
            requested_name=(data.requested_name or "").strip() or None,
            quantity=data.quantity, unit_note=data.unit_note, memo=data.memo,
            added_at=now)
        db.add(item)
    await db.commit()
    return CartItemAddedOut(success=True, cart_id=cart.cart_id,
                            cart_item_id=item.cart_item_id, quantity=item.quantity)
