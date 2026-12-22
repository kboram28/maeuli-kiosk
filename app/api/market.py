# ============================================================
# 장터(공동구매) API — 명세서 v15 5.9 MKT
#   GET    /api/market/visits                  다음 방문 일정(일정만)        MVP-11 = API-MKT-01
#   GET    /api/market/products                자주 찾는 품목               API-MKT-02
#   POST   /api/market/cart/items              장바구니 담기                API-MKT-16
#   GET    /api/market/cart                    장바구니 보기                API-MKT-17
#   PATCH  /api/market/cart/items/{id}         장바구니 수량 변경           API-MKT-18
#   DELETE /api/market/cart/items/{id}         장바구니 한 줄 빼기          API-MKT-18
#   DELETE /api/market/cart                    장바구니 비우기              API-MKT-18
# 모델(AI)의 app/ai/services/market_service.py 도 같은 API 를 쓴다.
#
# 상품·방문 일정 조회는 비회원도 볼 수 있다(유효한 세션은 필요). 장바구니는 본인 확인이 끝난 회원만 쓴다.
# 장바구니 주인은 요청의 member_id 가 아니라 세션의 회원으로 정한다.
# 예상 단가는 참고용이다(실제 가격과 다를 수 있음).
# ============================================================

import uuid
from datetime import date, datetime, timezone

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.app_config import get_config_bool
from app.core.db import get_session
from app.core.errors import AppError
from app.core.input_limits import MAX_ITEM_QUANTITY  # [백엔드 추가] 261222 — 보안 점검 4
from app.core.kiosk import require_member, require_valid_session
from app.core.time import now_kst, to_kst_iso, weekday_label
from app.models.mvp import MarketCart, MarketCartItem, MarketProduct, MarketVisit


router = APIRouter(prefix="/market", tags=["market"])

VISIT_STATUS_LABELS = {"OPEN": "요청 받는 중", "CLOSED": "요청 마감",
                       "DONE": "방문 완료", "CANCELLED": "방문 취소"}
ITEM_STATUS_LABELS = {"REQUESTED": "요청 접수", "SENT": "마트 전달", "READY": "준비 완료",
                      "OUT_OF_STOCK": "품절 — 요청 취소", "CANCELLED": "취소",
                      "RECEIVED": "수령 완료", "NOT_RECEIVED": "미수령"}
EXPECTED_TOTAL_LABEL = "예상 가격"


# ── 출력 모양 ─────────────────────────────────────────────────
class StatusOut(BaseModel):
    code: str
    label: str


class ProductOut(BaseModel):
    product_id: str
    product_name: str
    spec_capacity: str | None
    spec_package: str | None
    spec_count: str | None
    spec_note: str | None
    category: str | None
    image_key: str | None
    expected_unit_price: int | None      # 마트가 입력한 예상 단가(원). 값이 없으면 화면이 '가격 미정'으로 표시
    expected_price_as_of: datetime | None
    is_virtual: bool
    # ↓ 모델 호환용 (기존 이름)
    mart_id: str | None = None
    price_hint: int | None = None
    is_active: bool = True


class VisitOut(BaseModel):
    visit_id: str
    mart_name: str | None
    visit_date: date
    arrival_time_text: str | None
    pickup_place: str | None = None  # [백엔드 추가] 261109 — FE 요청: 받는 곳
    order_deadline_at: str  # [백엔드 수정] 261110 — FE 요청: 관리자 API처럼 KST ISO(+09:00)로 통일
    status: StatusOut
    # ↓ 모델 호환용 (기존 이름)
    mart_id: str | None = None
    village_id: str | None = None
    visit_status: str | None = None
    cancel_reason: str | None = None


class VisitsOut(BaseModel):
    """방문 일정만 준다. 상품 목록은 GET /api/market/products 로 따로 받는다 (팀 결정)."""
    visits: list[VisitOut]
    sentences: list[str]                 # "다음 트럭은 금요일에 와요."


class ProductsOut(BaseModel):
    products: list[ProductOut]
    next_cursor: str | None


class ExpectedTotalOut(BaseModel):
    amount: int
    label: str
    excluded_item_count: int             # 예상 단가를 몰라서 합계에서 뺀 품목 수


class CartItemOut(BaseModel):
    cart_item_id: str
    cart_id: str
    product_id: str | None
    product_name: str | None
    requested_name: str | None           # 목록에 없는 물건(free_text)
    quantity: int
    unit_note: str | None
    memo: str | None
    expected_unit_price: int | None
    expected_amount: int | None
    added_at: datetime


class CartOut(BaseModel):
    cart_id: str
    member_id: str
    visit_id: str | None
    expires_at: datetime | None
    submitted_request_id: str | None
    created_at: datetime
    updated_at: datetime


class CartWithItemsOut(BaseModel):
    cart: CartOut | None
    items: list[CartItemOut]
    expected_total: ExpectedTotalOut


class CartItemIn(BaseModel):
    member_id: str | None = None   # 무시됨: 회원은 세션으로 정한다 (모델 호환용으로만 남김)
    visit_id: str | None = None    # 없으면 가장 가까운 OPEN 방문
    product_id: str | None = None
    # 목록에 없는 물건은 product_id 대신 free_text(주민이 말한 이름)를 보낸다 (5.9.2). requested_name 도 같은 뜻.
    free_text: str | None = None
    requested_name: str | None = None
    quantity: int
    unit_note: str | None = None
    memo: str | None = None


class CartItemPatchIn(BaseModel):
    quantity: int | None = None
    memo: str | None = None


class CartItemAddedOut(BaseModel):
    success: bool
    cart_id: str
    cart_item_id: str
    quantity: int
    item: CartItemOut


# ── 공통 도구 (주문 API 도 함께 쓴다) ──────────────────────────────
# [백엔드 추가] 261109 — FE 요청(BE팀 결정 가): 관리자가 마감 시각을 비워 보내면 쓰는 기본값.
# 방문 2일 전 18시(KST). 관리자가 직접 값을 넣으면 이 기본값은 쓰이지 않는다.
def default_order_deadline(visit_date: date) -> datetime:
    from datetime import timedelta

    from app.core.time import KST
    day = visit_date - timedelta(days=2)
    return datetime.combine(day, datetime.min.time(), tzinfo=KST).replace(hour=18)


def visit_status(visit: MarketVisit) -> StatusOut:
    """방문 상태. 요청 받는 중(OPEN)이어도 요청 마감 시각이 지나면 요청 마감(CLOSED)."""
    code = visit.visit_status
    if code == "OPEN" and visit.order_deadline_at < datetime.now(timezone.utc):
        code = "CLOSED"
    return StatusOut(code=code, label=VISIT_STATUS_LABELS.get(code, code))


def amount(unit_price: int | None, quantity: int) -> int | None:
    return unit_price * quantity if unit_price is not None else None


def total_of(lines: list[tuple[int | None, int]]) -> ExpectedTotalOut:
    """[(예상 단가, 수량)] -> 예상 가격 합계. 단가를 모르는 품목은 합계에서 빼고 개수만 알려 준다."""
    total = sum(p * q for p, q in lines if p is not None)
    return ExpectedTotalOut(amount=total, label=EXPECTED_TOTAL_LABEL,
                            excluded_item_count=sum(1 for p, _ in lines if p is None))


def visit_out(v: MarketVisit) -> VisitOut:
    return VisitOut(
        visit_id=v.visit_id, mart_name=v.mart_name, visit_date=v.visit_date,
        arrival_time_text=v.arrival_time_text, pickup_place=v.pickup_place,
        order_deadline_at=to_kst_iso(v.order_deadline_at),
        status=visit_status(v),
        mart_id=v.mart_id, village_id=v.village_id, visit_status=v.visit_status,
        cancel_reason=v.cancel_reason)


def product_out(p: MarketProduct) -> ProductOut:
    return ProductOut(
        product_id=p.product_id, product_name=p.product_name,
        spec_capacity=p.spec_capacity, spec_package=p.spec_package,
        spec_count=p.spec_count, spec_note=p.spec_note, category=p.category,
        image_key=p.image_key or p.product_id, expected_unit_price=p.price_hint,
        expected_price_as_of=p.expected_price_as_of, is_virtual=p.is_virtual,
        mart_id=p.mart_id, price_hint=p.price_hint, is_active=p.is_active)


def _visit_not_open() -> AppError:
    return AppError("VISIT_NOT_OPEN", 409, "요청을 받지 않는 방문 일정", "reprompt",
                    ["지금은 요청을 받는 방문 일정이 없어요."])


def deadline_passed() -> AppError:
    return AppError("ORDER_DEADLINE_PASSED", 409, "공동구매 요청 마감 이후", "connect_operator",
                    ["방문 날 마트 직원에게", "말씀해 주세요."])


async def open_visit_for(db: AsyncSession, visit_id: str | None, village_id: str | None) -> MarketVisit:
    """요청을 받는 방문 일정을 찾는다. visit_id 가 없으면 이 마을에서 가장 가까운 OPEN 방문."""
    if visit_id:
        visit = await db.get(MarketVisit, visit_id)
        if visit is None:
            raise AppError("RESOURCE_NOT_FOUND", 404, "방문 일정을 찾을 수 없음", "retry",
                           ["찾는 내용이 없어요."])
    else:
        stmt = (select(MarketVisit)
                .where(MarketVisit.visit_status == "OPEN",
                       MarketVisit.order_deadline_at > datetime.now(timezone.utc))
                .order_by(MarketVisit.visit_date))
        if village_id:
            stmt = stmt.where(MarketVisit.village_id == village_id)
        visit = (await db.execute(stmt.limit(1))).scalar_one_or_none()
        if visit is None:
            raise _visit_not_open()
    if visit.visit_status != "OPEN":
        raise _visit_not_open()
    # 마감이 지난 방문으로 담으면 그 방문에 넣지 않고, 아직 신청할 수 있는 다음 방문으로 넘긴다.
    if visit.order_deadline_at < datetime.now(timezone.utc):
        nxt = await _next_open_visit(db, village_id or visit.village_id)
        if nxt is None:
            raise deadline_passed()
        return nxt
    return visit


# ── 방문 일정 · 상품 ──────────────────────────────────────────
async def _active_products(db: AsyncSession, q: str | None = None, category: str | None = None):
    # [백엔드 수정] 261021 — 데이터 담당자 요청으로 진열 순서(sort_order) 기준 정렬로 변경.
    # 값이 없는 상품(아직 분류 안 된 것)은 맨 뒤로, 그 안에서는 product_id로 안정적인 순서를 둔다.
    stmt = (select(MarketProduct).where(MarketProduct.is_active.is_(True))
            .order_by(MarketProduct.sort_order.asc().nulls_last(), MarketProduct.product_id))
    if q:
        stmt = stmt.where(MarketProduct.product_name.contains(q))
    if category:
        stmt = stmt.where(MarketProduct.category == category)
    return (await db.execute(stmt)).scalars().all()


@router.get("/visits", response_model=VisitsOut,
            summary="API-MKT-01 다음 방문 일정 (MVP-11) — 일정만, 상품은 /market/products")
async def list_visits(limit: int = Query(default=4, ge=1, le=20),
                      session: dict = Depends(require_valid_session),
                      db: AsyncSession = Depends(get_session)):
    today = now_kst().date()
    # 이 단말의 마을에 올 방문 중 오늘 이후 것만, 가까운 순 (다른 마을 일정이 섞이지 않게)
    stmt = (select(MarketVisit)
            .where(MarketVisit.village_id == session["village_id"],
                   MarketVisit.visit_status != "CANCELLED",   # 취소된 방문은 '다음 트럭'으로 보여주지 않는다
                   MarketVisit.visit_date >= today)
            .order_by(MarketVisit.visit_date).limit(limit))
    visits = (await db.execute(stmt)).scalars().all()
    sentences = []
    if visits:
        v = visits[0]
        days = (v.visit_date - today).days
        when = "오늘" if days == 0 else f"{weekday_label(v.visit_date)}"
        sentences.append(f"다음 트럭은 {when}에 와요.")
    else:
        sentences.append("예정된 트럭 방문이 아직 없어요.")
    return VisitsOut(visits=[visit_out(v) for v in visits], sentences=sentences)


@router.get("/products", response_model=ProductsOut, summary="API-MKT-02 자주 찾는 품목")
async def list_products(q: str | None = None, category: str | None = None,
                        limit: int = Query(default=4, ge=1, le=100),
                        cursor: str | None = None,
                        session: dict = Depends(require_valid_session),
                        db: AsyncSession = Depends(get_session)):
    rows = await _active_products(db, q, category)
    start = int(cursor) if cursor and cursor.isdigit() else 0
    page = rows[start:start + limit]
    nxt = str(start + limit) if start + limit < len(rows) else None
    return ProductsOut(products=[product_out(p) for p in page], next_cursor=nxt)


# ── 장바구니 ─────────────────────────────────────────────────
async def _open_cart(db: AsyncSession, member_id: str, visit_id: str | None = None,
                     by_visit: bool = False) -> MarketCart | None:
    stmt = select(MarketCart).where(MarketCart.member_id == member_id,
                                    MarketCart.submitted_request_id.is_(None))
    if by_visit:
        stmt = stmt.where(MarketCart.visit_id == visit_id) if visit_id \
            else stmt.where(MarketCart.visit_id.is_(None))
    elif visit_id:
        stmt = stmt.where(MarketCart.visit_id == visit_id)
    return (await db.execute(
        stmt.order_by(MarketCart.updated_at.desc()).limit(1))).scalar_one_or_none()


async def _next_open_visit(db: AsyncSession, village_id: str | None) -> MarketVisit | None:
    stmt = (select(MarketVisit)
            .where(MarketVisit.visit_status == "OPEN",
                   MarketVisit.order_deadline_at > datetime.now(timezone.utc))
            .order_by(MarketVisit.visit_date))
    if village_id:
        stmt = stmt.where(MarketVisit.village_id == village_id)
    return (await db.execute(stmt.limit(1))).scalar_one_or_none()


async def _clear_if_expired(db: AsyncSession, cart: MarketCart, village_id: str | None = None) -> bool:
    """장바구니는 방문 일정의 요청 마감 시각까지만 유지한다.
    [백엔드 수정] 261006 — 마감이 지나면 장바구니를 그냥 비워서, 제출을 못 하고 넘어가면 담아둔
    물건이 통째로 사라지는 문제가 있었음(공동구매 "회차 넘기기" 요청). 이제 마감이 지나면 먼저
    다음 OPEN 방문으로 장바구니를 그대로 옮기고, 옮길 다음 방문이 없을 때만 비운다."""
    visit = await db.get(MarketVisit, cart.visit_id) if cart.visit_id else None
    if not visit or visit.order_deadline_at >= datetime.now(timezone.utc):
        return False
    # 방문일 자체가 지난 장바구니는 다음 방문에 합치지 않는다. 신청내역의 지난 방문으로 남긴다.
    if visit.visit_date < now_kst().date():
        return False

    next_visit = await _next_open_visit(db, village_id)
    if next_visit:
        existing = await _open_cart(db, cart.member_id, next_visit.visit_id, by_visit=True)
        if existing and existing.cart_id != cart.cart_id:
            # 다음 방문에 이미 따로 담아 둔 장바구니가 있으면 합친다 (같은 상품은 수량을 더한다)
            moving = (await db.execute(
                select(MarketCartItem).where(MarketCartItem.cart_id == cart.cart_id))).scalars().all()
            existing_items = (await db.execute(
                select(MarketCartItem).where(MarketCartItem.cart_id == existing.cart_id))).scalars().all()
            by_key = {(i.product_id, i.requested_name): i for i in existing_items}
            for item in moving:
                key = (item.product_id, item.requested_name)
                dup = by_key.get(key)
                if dup:
                    dup.quantity += item.quantity
                    await db.delete(item)
                else:
                    item.cart_id = existing.cart_id
            # 옮긴 품목 삭제·재배정이 먼저 반영돼야, 빈 장바구니 삭제가 외래키 오류 없이 된다
            await db.flush()
            await db.delete(cart)
            existing.updated_at = datetime.now(timezone.utc)
        else:
            cart.visit_id = next_visit.visit_id
            cart.updated_at = datetime.now(timezone.utc)
        await db.commit()
        return False

    # 옮길 다음 방문이 없으면 지금처럼 비운다
    await db.execute(delete(MarketCartItem).where(MarketCartItem.cart_id == cart.cart_id))
    cart.expires_at = visit.order_deadline_at
    await db.commit()
    return True


async def _roll_expired_carts(db: AsyncSession, member_id: str, village_id: str | None) -> None:
    """마감만 지난 장바구니를 다음 방문으로 옮긴다. 방문일이 지난 것은 그대로 둔다."""
    ids = (await db.execute(
        select(MarketCart.cart_id).where(MarketCart.member_id == member_id,
                                         MarketCart.submitted_request_id.is_(None)))).scalars().all()
    for cart_id in ids:
        cart = await db.get(MarketCart, cart_id)
        if cart is None or cart.submitted_request_id:
            continue
        await _clear_if_expired(db, cart, village_id)


async def _cart_item_out(db: AsyncSession, item: MarketCartItem) -> CartItemOut:
    product = await db.get(MarketProduct, item.product_id) if item.product_id else None
    unit = product.price_hint if product else None
    return CartItemOut(
        cart_item_id=item.cart_item_id, cart_id=item.cart_id, product_id=item.product_id,
        product_name=product.product_name if product else None,
        requested_name=item.requested_name, quantity=item.quantity,
        unit_note=item.unit_note, memo=item.memo, expected_unit_price=unit,
        expected_amount=amount(unit, item.quantity), added_at=item.added_at)


async def _my_cart_item(db: AsyncSession, member_id: str, cart_item_id: str) -> MarketCartItem:
    item = await db.get(MarketCartItem, cart_item_id, with_for_update=True)
    cart = await db.get(MarketCart, item.cart_id) if item else None
    if item is None or cart is None:
        raise AppError("RESOURCE_NOT_FOUND", 404, "장바구니 품목을 찾을 수 없음", "retry",
                       ["찾는 내용이 없어요."])
    if cart.member_id != member_id:
        raise AppError("OWNER_MISMATCH", 403, "본인 소유가 아닌 장바구니", "none",
                       ["내 장바구니가 아니에요."])
    if cart.submitted_request_id:      # 이미 주문된 장바구니의 줄은 고칠 수 없다
        raise AppError("ALREADY_PROCESSED", 409, "이미 주문된 장바구니", "none",
                       ["이미 주문한 장바구니예요."])
    return item


@router.get("/cart", response_model=CartWithItemsOut, summary="API-MKT-17 장바구니 보기")
async def get_cart(visit_id: str | None = None,
                   member: dict = Depends(require_member),
                   db: AsyncSession = Depends(get_session)):
    empty = CartWithItemsOut(cart=None, items=[], expected_total=total_of([]))
    # 마감만 지난 장바구니는 조회 전에 다음 방문으로 옮겨, 그 다음에 담은 물건과 한곳에 둔다.
    await _roll_expired_carts(db, member["member_id"], member.get("village_id"))
    target = visit_id
    if visit_id:
        asked = await db.get(MarketVisit, visit_id)
        if asked and asked.order_deadline_at < datetime.now(timezone.utc):
            nxt = await _next_open_visit(db, member.get("village_id"))
            target = nxt.visit_id if nxt else visit_id
    cart = await _open_cart(db, member["member_id"], target)
    if cart is None:
        return empty
    items = (await db.execute(
        select(MarketCartItem).where(MarketCartItem.cart_id == cart.cart_id)
        .order_by(MarketCartItem.added_at))).scalars().all()
    outs = [await _cart_item_out(db, i) for i in items]
    return CartWithItemsOut(
        cart=CartOut.model_validate(cart, from_attributes=True), items=outs,
        expected_total=total_of([(o.expected_unit_price, o.quantity) for o in outs]))


@router.post("/cart/items", response_model=CartItemAddedOut, status_code=201,
             summary="API-MKT-16 장바구니 담기")
async def add_cart_item(data: CartItemIn, member: dict = Depends(require_member),
                        db: AsyncSession = Depends(get_session)):
    member_id = member["member_id"]
    free_text = (data.free_text or data.requested_name or "").strip() or None

    errors = []
    if not 1 <= data.quantity <= MAX_ITEM_QUANTITY:  # [백엔드 수정] 261222 — 보안 점검 4: 상한 추가
        errors.append({"field": "quantity", "reason": "invalid"})
    if not data.product_id and not free_text:
        errors.append({"field": "product_id", "reason": "missing"})
    if data.product_id and free_text:
        errors.append({"field": "free_text", "reason": "product_id_and_free_text_both"})
    # [백엔드 추가] 261027 — market.free_text_on이 꺼져 있으면 목록에 없는 물건(별도 물품)은
    # 터치 경로로도 담을 수 없다(PM 결정, 프론트 VITE_MARKET_EXTRA_ON과 짝).
    if (not data.product_id and free_text
            and not await get_config_bool(db, "market.free_text_on")):
        errors.append({"field": "product_id", "reason": "free_text_disabled"})
    if errors:
        raise AppError("VALIDATION_FAILED", 400, "필수값 누락 또는 형식 오류", "reprompt",
                       ["입력한 내용을 다시 확인해 주세요."], field_errors=errors)

    if data.product_id:
        product = await db.get(MarketProduct, data.product_id)
        if product is None or not product.is_active:
            raise AppError("RESOURCE_NOT_FOUND", 404, "상품을 찾을 수 없음", "retry",
                           ["찾는 상품이 없어요."])

    # 마감이 지난 장바구니를 먼저 다음 방문으로 옮긴 뒤, 그 방문에 새로 담는다.
    await _roll_expired_carts(db, member_id, member.get("village_id"))
    visit = await open_visit_for(db, data.visit_id, member["village_id"])

    now = datetime.now(timezone.utc)
    cart = await _open_cart(db, member_id, visit.visit_id, by_visit=True)
    if cart is None:
        cart = MarketCart(cart_id=f"cart_{uuid.uuid4().hex[:8]}", member_id=member_id,
                          visit_id=visit.visit_id, created_at=now, updated_at=now)
        db.add(cart)
        await db.flush()
    else:
        cart.updated_at = now
        # [백엔드 수정] 261006 — 이 방문으로 전에 만료 처리된 적 있는 장바구니를 다시 쓰는 경우,
        # 그때 남겨둔 expires_at이 그대로 있으면 지금 막 담았는데도 주문 확정 때 "만료됨"으로
        # 잘못 걸린다. 지금 실제로 담고 있으니 그 표시를 지운다.
        cart.expires_at = None

    # 같은 품목을 다시 담으면 수량을 더한다 (목록에 없는 물건은 같은 이름이면 더함)
    same = select(MarketCartItem).where(MarketCartItem.cart_id == cart.cart_id)
    same = same.where(MarketCartItem.product_id == data.product_id) if data.product_id \
        else same.where(MarketCartItem.requested_name == free_text)
    item = (await db.execute(same.limit(1))).scalar_one_or_none()
    if item:
        # [백엔드 추가] 261222 — 보안 점검 4: 여러 번 담아 더한 합계도 상한을 넘지 않게
        if item.quantity + data.quantity > MAX_ITEM_QUANTITY:
            raise AppError("VALIDATION_FAILED", 400, f"수량 합계가 {MAX_ITEM_QUANTITY}개를 넘음", "reprompt",
                           [f"한 품목은 {MAX_ITEM_QUANTITY}개까지 담을 수 있어요."],
                           field_errors=[{"field": "quantity", "reason": "too_large"}])
        item.quantity += data.quantity
    else:
        item = MarketCartItem(
            cart_item_id=f"cart_item_{uuid.uuid4().hex[:8]}", cart_id=cart.cart_id,
            product_id=data.product_id, requested_name=free_text,
            quantity=data.quantity, unit_note=data.unit_note, memo=data.memo, added_at=now)
        db.add(item)
    await db.commit()
    return CartItemAddedOut(success=True, cart_id=cart.cart_id, cart_item_id=item.cart_item_id,
                            quantity=item.quantity, item=await _cart_item_out(db, item))


@router.patch("/cart/items/{cart_item_id}", response_model=CartItemOut,
              summary="API-MKT-18 장바구니 수량·메모 변경")
async def patch_cart_item(cart_item_id: str, data: CartItemPatchIn,
                          member: dict = Depends(require_member),
                          db: AsyncSession = Depends(get_session)):
    item = await _my_cart_item(db, member["member_id"], cart_item_id)
    if data.quantity is not None:
        if data.quantity < 1:
            raise AppError("VALIDATION_FAILED", 400, "수량은 1 이상이어야 함", "reprompt",
                           ["수량은 1개 이상이어야 해요."],
                           field_errors=[{"field": "quantity", "reason": "invalid"}])
        if data.quantity > MAX_ITEM_QUANTITY:  # [백엔드 추가] 261222 — 보안 점검 4
            raise AppError("VALIDATION_FAILED", 400, f"수량은 {MAX_ITEM_QUANTITY} 이하여야 함", "reprompt",
                           [f"한 품목은 {MAX_ITEM_QUANTITY}개까지 담을 수 있어요."],
                           field_errors=[{"field": "quantity", "reason": "too_large"}])
        item.quantity = data.quantity
    if data.memo is not None:
        item.memo = data.memo
    await db.commit()
    return await _cart_item_out(db, item)


@router.delete("/cart/items/{cart_item_id}", summary="API-MKT-18 장바구니 한 줄 빼기")
async def delete_cart_item(cart_item_id: str, member: dict = Depends(require_member),
                           db: AsyncSession = Depends(get_session)):
    item = await _my_cart_item(db, member["member_id"], cart_item_id)
    await db.delete(item)
    await db.commit()
    return {"deleted": True, "cart_item_id": cart_item_id}


@router.delete("/cart", summary="API-MKT-20 장바구니 전체 비우기")
async def clear_cart(visit_id: str | None = None, member: dict = Depends(require_member),
                     db: AsyncSession = Depends(get_session)):
    """그 방문일의 제출 전 장바구니에서 줄을 모두 지운다. 장바구니(cart_id)는 남긴다.
    장바구니가 없거나 이미 비어 있어도 200 (같은 요청을 여러 번 보내도 결과가 같다).
    이미 주문된 장바구니는 건드리지 않는다."""
    cart = await _open_cart(db, member["member_id"], visit_id)
    removed = 0
    if cart:
        removed = len((await db.execute(
            select(MarketCartItem.cart_item_id).where(MarketCartItem.cart_id == cart.cart_id)
        )).scalars().all())
        await db.execute(delete(MarketCartItem).where(MarketCartItem.cart_id == cart.cart_id))
        cart.updated_at = datetime.now(timezone.utc)
        await db.commit()
    return {"cart_id": cart.cart_id if cart else None, "items": [],
            "cleared": True, "removed_count": removed}
