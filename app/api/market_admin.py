# ============================================================
# 장터(공동구매) 마트 대시보드 — 명세서 v15 5.9 MKT (관리자 전용)
#   POST /api/admin/market/visits                         회차 만들기(마감 포함)    API-MKT-13 [백엔드 추가]
#   PATCH /api/admin/market/visits/{visitId}               회차 수정(마감 변경·취소) API-MKT-14 [백엔드 추가]
#   GET  /api/admin/market/visits                         방문 일정 목록 (최소)     API-MKT-08 (일부)
#   GET  /api/admin/market/visits/{visitId}/pickup-list   주민별 수령 목록          API-MKT-10
#   POST /api/admin/market/visits/{visitId}/replies       품목 회신(준비/품절)      API-MKT-11
#   POST /api/admin/market/visits/{visitId}/receipts      수령 기록                API-MKT-12
#   GET    /api/admin/market/products                    상품 목록 (관리자)         [백엔드 추가] 261125
#   POST   /api/admin/market/products                    상품 등록                 [백엔드 추가] 261125
#   PATCH  /api/admin/market/products/{productId}         상품 수정(숨기기 포함)     [백엔드 추가] 261125
# 마트 담당자(MART_STAFF, 자기 마트만) · 이장님(VILLAGE_HEAD, 조회만, 자기 마을만).
# 결제·환불은 시스템 범위 밖이다 — 방문일 현장 결제(1.5 #36), 환불은 다루지 않는다.
#
# [백엔드 추가] 261125 — 사용자 결정: 지금까지 장터 상품(market_product)은 전부 모델팀이 만든
# 가상 데이터(scripts/seed_market.py)였고, 실제 마트 사장님이 상품을 올릴 방법이 없었다(회차
# 만들기가 BE-038 전까지 시드 스크립트로만 생겼던 것과 같은 상황). BE-038과 같은 구조로
# market_visit_manage 권한(MART_STAFF)을 그대로 써서 상품 등록·수정 API를 신설한다.
#
# [백엔드 추가] 261105 — BE-038: 명세서 v15에는 회차(방문 일정)를 만드는 API가 없어서,
# 지금까지는 scripts/seed_market.py 같은 시드 스크립트로만 회차가 생겼다(운영에서 못 씀).
# 마트 담당자가 직접 "이 마트가 이 날짜에 이 마을들을 방문한다 + 요청 마감은 언제까지다"를
# 등록/수정할 수 있게 POST·PATCH를 새로 만든다. market_visit_manage 권한(MART_STAFF)에 이미
# 있던 걸 실제로 쓰는 API로 채우는 것 — 권한 자체를 새로 만들지는 않는다.
#
# [백엔드 추가] 261013 — 명세서의 line_key(취합표 줄) 대신 item_ids로 바로 지정한다
# (API-MKT-09 품목별 취합표를 아직 안 만들어서 line_key를 만들 데이터가 없음).
#
# [백엔드 추가] 261013 — 명세서에는 없는 reorder 옵션. OUT_OF_STOCK(품절)·NOT_RECEIVED(미수령)
# 기록 때 reorder=true를 같이 보내면 그 품목을 다음 방문 일정 장바구니에 그대로 담아 준다.
# 명세서 1.5 #35 "다시 사려면 새 요청으로만 받고 원래 품목과 연결하지 않는다"는 그대로 지킨다 —
# DB 외래키로 원래 품목과 연결하지 않고, 그냥 새 장바구니 줄 하나를 만들어 줄 뿐이다.
# ============================================================
import hashlib
import json as _json
import uuid
from datetime import date, datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, Header
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.market import (
    ITEM_STATUS_LABELS,
    StatusOut,
    _next_open_visit,
    _open_cart,
    default_order_deadline,
    visit_status,
)
from app.core.admin_auth import DEVELOPER, accessible_villages, require_roles
from app.core.audit import write_audit
from app.core.crypto import decrypt_text  # [백엔드 추가] 261019
from app.core.db import get_session
from app.core.errors import AppError, permission_denied, validation_failed
from app.core.redis_client import redis_client
from app.core.time import to_kst_iso  # [백엔드 추가] 261030 — FE 요청: pickup-list에 주문 시각
from app.models.mvp import (
    AdminAccount,
    MarketCart,
    MarketCartItem,
    MarketProduct,  # [백엔드 추가] 261030 — FE 요청: items[]에 분류 추가
    MarketRequest,
    MarketRequestItem,
    MarketVisit,
    Member,
    Village,  # [백엔드 추가] 261105 — BE-038: 회차 만들 때 마을 존재 확인용
)

router = APIRouter(prefix="/admin/market", tags=["market"])


# ── 권한: 마트 담당자는 자기 마트, 이장님은 자기 마을만 (제작자는 전체) ─────────
async def _check_visit_access(db: AsyncSession, account: AdminAccount, visit: MarketVisit) -> None:
    if account.role == DEVELOPER:  # [백엔드 추가] 261102
        return
    if account.role == "MART_STAFF":
        if not account.mart_id or account.mart_id != visit.mart_id:
            raise permission_denied()
    elif account.role == "VILLAGE_HEAD":
        villages = await accessible_villages(db, account)
        if visit.village_id not in [str(v.village_id) for v in villages]:
            raise permission_denied()
    else:
        raise permission_denied()


async def _get_visit(db: AsyncSession, account: AdminAccount, visit_id: str) -> MarketVisit:
    visit = await db.get(MarketVisit, visit_id)
    if visit is None:
        raise AppError("RESOURCE_NOT_FOUND", 404, "방문 일정을 찾을 수 없음", "retry", ["찾는 내용이 없어요."])
    await _check_visit_access(db, account, visit)
    return visit


def _visit_not_closed() -> AppError:
    return AppError("VISIT_NOT_CLOSED", 409, "요청 마감 전이라 마트 회신·수령 기록 불가", "retry",
                    ["요청 마감 뒤에 할 수 있어요."])


def _already_processed() -> AppError:
    return AppError("ALREADY_PROCESSED", 409, "수령 기록이 끝난 품목", "none", ["이미 처리된 품목이에요."])


def _cancelled_item_not_replyable() -> AppError:
    # [백엔드 추가] 261030 — FE 요청: 주민이 취소한 품목은 화면에서 회신 대상으로 안 보내지만,
    # 잘못된 요청이나 오래 열린 화면 대비로 서버에서도 막는다.
    return AppError("CANCELLED_ITEM_NOT_REPLYABLE", 409, "주민이 취소한 품목", "none",
                    ["주민이 취소한 품목이에요."])


def _item_not_replied() -> AppError:
    # [백엔드 추가] 261027 — 프론트 지적(FE→BE 7-3 Q1): 회신(READY·OUT_OF_STOCK)도 안 한
    # 품목이 바로 수령 기록될 수 있던 문제. 회신된 품목만 수령 기록할 수 있게 막는다.
    return AppError("ITEM_NOT_REPLIED", 409, "회신하지 않은 품목", "none", ["아직 회신하지 않은 품목이에요."])


# [백엔드 추가] 261027 — 프론트 요청(FE→BE 7-3 Q5): openapi 오류 응답 예시.
_FORBIDDEN_EXAMPLE = {"description": "역할·소속 마트/마을이 맞지 않음", "content": {"application/json": {"example": {
    "error_code": "PERMISSION_DENIED", "message": "역할 또는 행위 권한이 없음", "next_action": "none"}}}}
_REPLIES_RESPONSES = {
    403: _FORBIDDEN_EXAMPLE,
    409: {"description": "마감 전이거나 이미 처리된 품목", "content": {"application/json": {"example": {
        "error_code": "VISIT_NOT_CLOSED", "message": "요청 마감 전이라 마트 회신·수령 기록 불가",
        "next_action": "retry", "user_sentences": ["요청 마감 뒤에 할 수 있어요."]}}}},
}
_RECEIPTS_RESPONSES = {
    403: _FORBIDDEN_EXAMPLE,
    409: {"description": "마감 전 · 회신 안 한 품목 · Idempotency-Key 재사용", "content": {"application/json": {"example": {
        "error_code": "ITEM_NOT_REPLIED", "message": "회신하지 않은 품목", "next_action": "none",
        "user_sentences": ["아직 회신하지 않은 품목이에요."]}}}},
}


# ── 재주문: 다음 OPEN 방문 장바구니에 그대로 담는다 (원래 품목과 연결하지 않음) ──
async def _reorder_to_next_visit(db: AsyncSession, member_id: str, village_id: str | None,
                                 product_id: str | None, requested_name: str | None,
                                 quantity: int, unit_note: str | None) -> bool:
    next_visit = await _next_open_visit(db, village_id)
    if next_visit is None:
        return False
    now = datetime.now(timezone.utc)
    cart = await _open_cart(db, member_id, next_visit.visit_id, by_visit=True)
    if cart is None:
        cart = MarketCart(cart_id=f"cart_{uuid.uuid4().hex[:8]}", member_id=member_id,
                          visit_id=next_visit.visit_id, created_at=now, updated_at=now)
        db.add(cart)
        await db.flush()
    else:
        cart.updated_at = now
        cart.expires_at = None
    same = select(MarketCartItem).where(MarketCartItem.cart_id == cart.cart_id)
    same = same.where(MarketCartItem.product_id == product_id) if product_id \
        else same.where(MarketCartItem.requested_name == requested_name)
    existing_item = (await db.execute(same.limit(1))).scalar_one_or_none()
    if existing_item:
        existing_item.quantity += quantity
    else:
        db.add(MarketCartItem(
            cart_item_id=f"cart_item_{uuid.uuid4().hex[:8]}", cart_id=cart.cart_id,
            product_id=product_id, requested_name=requested_name,
            quantity=quantity, unit_note=unit_note,
            memo="재주문(품절·미수령)", added_at=now))
    return True


# ── 회차 만들기·수정 (API-MKT-07·13) [백엔드 추가] 261105 — BE-038 ──────────
# [백엔드 수정] 261110 — 명세서 ID와 맞춤: 만들기 = API-MKT-07, 수정·완료·취소 = API-MKT-13 (전에는 13·14로 적혀 있었음)
# 권한: market_visit_manage는 MART_STAFF만 갖고 있다(VILLAGE_HEAD는 market_read뿐,
# 즉 조회만). _check_visit_access는 VILLAGE_HEAD도 통과시키므로(조회용) 만들기·수정에는
# 쓰지 않고, 아래처럼 MART_STAFF(자기 마트만)·DEVELOPER(전체)만 통과시키는 걸 따로 둔다.
def _check_visit_manage_access(account: AdminAccount, mart_id: str) -> None:
    if account.role == DEVELOPER:
        return
    if account.role == "MART_STAFF" and account.mart_id == mart_id:
        return
    raise permission_denied()


def _village_not_found() -> AppError:
    return AppError("RESOURCE_NOT_FOUND", 404, "마을을 찾을 수 없음", "retry", ["찾는 마을이 없어요."])


def _deadline_not_future() -> AppError:
    return AppError("VALIDATION_FAILED", 422, "요청 마감 시각은 지금보다 뒤여야 함", "retry",
                    ["마감 시각을 다시 확인해 주세요."])


class VisitCreateIn(BaseModel):
    mart_id: str
    mart_name: str | None = None
    village_ids: list[str]  # 이 마트가 이 날짜에 방문하는 마을들. 마을마다 회차를 하나씩 만든다
    visit_date: date
    arrival_time_text: str | None = None
    # [백엔드 수정] 261110 — DB 컬럼(String(100)) 넘기면 500으로 터지던 것, 깨끗한 422로 거부되게 길이 검증 추가
    pickup_place: str | None = Field(default=None, max_length=100)  # [백엔드 추가] 261109 — FE 요청: 받는 곳
    # [백엔드 수정] 261109 — FE 요청(BE팀 결정 가): 비워 보내면 "방문 2일 전 18시"로 서버가 채움
    order_deadline_at: datetime | None = None


class VisitCreatedOut(BaseModel):
    visit_id: str
    village_id: str
    visit_date: date
    mart_name: str | None
    arrival_time_text: str | None
    pickup_place: str | None = None
    order_deadline_at: str
    status: StatusOut


class VisitsCreatedOut(BaseModel):
    visits: list[VisitCreatedOut]


@router.post("/visits", response_model=VisitsCreatedOut,
             summary="API-MKT-07 공동구매 회차 만들기(요청 마감 포함)")  # [백엔드 수정] 261110 ID 13 → 07
async def create_visits(data: VisitCreateIn,
                        account: AdminAccount = Depends(require_roles("MART_STAFF")),
                        db: AsyncSession = Depends(get_session)):
    _check_visit_manage_access(account, data.mart_id)
    village_ids = list(dict.fromkeys(data.village_ids))  # 중복 마을이 와도 회차를 중복 생성하지 않음
    if not village_ids:
        raise validation_failed([{"field": "village_ids", "reason": "empty"}])
    deadline = data.order_deadline_at if data.order_deadline_at is not None else default_order_deadline(data.visit_date)
    if deadline.tzinfo is None:
        deadline = deadline.replace(tzinfo=timezone.utc)
    if deadline <= datetime.now(timezone.utc):
        raise _deadline_not_future()

    village_uuids = []
    for vid in village_ids:
        try:
            village_uuids.append(uuid.UUID(vid))
        except ValueError:
            raise _village_not_found()
    found = (await db.execute(
        select(Village.village_id).where(Village.village_id.in_(village_uuids)))).scalars().all()
    if len(found) != len(village_uuids):
        raise _village_not_found()

    now = datetime.now(timezone.utc)
    created: list[MarketVisit] = []
    for vid in village_ids:
        visit = MarketVisit(
            visit_id=f"mkv_{uuid.uuid4().hex[:12]}", mart_id=data.mart_id, mart_name=data.mart_name,
            village_id=vid, visit_date=data.visit_date, arrival_time_text=data.arrival_time_text,
            pickup_place=data.pickup_place,
            order_deadline_at=deadline, visit_status="OPEN",
            created_by_account_id=str(account.account_id), created_at=now)
        db.add(visit)
        created.append(visit)
        write_audit(db, stage="SAVE", actor_type="ADMIN", result="SUCCESS",
                    account_id=account.account_id, target_type="market_visit", target_id=visit.visit_id)
    await db.commit()

    return VisitsCreatedOut(visits=[
        VisitCreatedOut(visit_id=v.visit_id, village_id=v.village_id, visit_date=v.visit_date,
                        mart_name=v.mart_name, arrival_time_text=v.arrival_time_text,
                        pickup_place=v.pickup_place,
                        order_deadline_at=to_kst_iso(v.order_deadline_at), status=visit_status(v))
        for v in created
    ])


class VisitUpdateIn(BaseModel):
    arrival_time_text: str | None = None
    # [백엔드 수정] 261110 — DB 컬럼(String(100)) 넘기면 500으로 터지던 것, 깨끗한 422로 거부되게 길이 검증 추가
    pickup_place: str | None = Field(default=None, max_length=100)  # [백엔드 추가] 261109 — FE 요청: 받는 곳
    order_deadline_at: datetime | None = None
    visit_status: Literal["OPEN", "CANCELLED", "DONE"] | None = None
    cancel_reason: str | None = None


@router.patch("/visits/{visit_id}", response_model=VisitCreatedOut,
              summary="API-MKT-13 회차 수정(요청 마감 변경·취소·완료 처리)")  # [백엔드 수정] 261110 ID 14 → 13
async def update_visit(visit_id: str, data: VisitUpdateIn,
                       account: AdminAccount = Depends(require_roles("MART_STAFF")),
                       db: AsyncSession = Depends(get_session)):
    visit = await db.get(MarketVisit, visit_id)
    if visit is None:
        raise AppError("RESOURCE_NOT_FOUND", 404, "방문 일정을 찾을 수 없음", "retry", ["찾는 내용이 없어요."])
    _check_visit_manage_access(account, visit.mart_id)

    if data.order_deadline_at is not None:
        deadline = data.order_deadline_at
        if deadline.tzinfo is None:
            deadline = deadline.replace(tzinfo=timezone.utc)
        if deadline <= datetime.now(timezone.utc):
            raise _deadline_not_future()
        visit.order_deadline_at = deadline
    if data.arrival_time_text is not None:
        visit.arrival_time_text = data.arrival_time_text
    # [백엔드 수정] 261112 — PM 지적: null을 보내도 "안 바꿈"으로 처리돼 받는 곳을 지울 방법이 없던 버그.
    # 보낸 필드인지(model_fields_set)로 구분해서, null을 명시적으로 보내면 지우기로 처리한다.
    if "pickup_place" in data.model_fields_set:
        visit.pickup_place = data.pickup_place
    if data.visit_status == "CANCELLED":
        if not data.cancel_reason:
            raise validation_failed([{"field": "cancel_reason", "reason": "required_when_cancelled"}])
        visit.visit_status = "CANCELLED"
        visit.cancel_reason = data.cancel_reason
    elif data.visit_status is not None:
        visit.visit_status = data.visit_status

    write_audit(db, stage="SAVE", actor_type="ADMIN", result="SUCCESS",
                account_id=account.account_id, target_type="market_visit", target_id=visit.visit_id)
    await db.commit()

    return VisitCreatedOut(visit_id=visit.visit_id, village_id=visit.village_id,
                           visit_date=visit.visit_date, mart_name=visit.mart_name,
                           arrival_time_text=visit.arrival_time_text,
                           pickup_place=visit.pickup_place,
                           order_deadline_at=to_kst_iso(visit.order_deadline_at),
                           status=visit_status(visit))


# ── 방문 일정 목록 (API-MKT-08 최소) ──────────────────────────
class VisitAdminOut(BaseModel):
    visit_id: str
    visit_date: date
    mart_name: str | None
    status: StatusOut
    requested_item_count: int
    # [백엔드 추가] 261104 — FE 요청: 마트 준비 게시판(MB-01~03)의 「받는 곳·시간」「요청 마감」
    # 칸·「마감 뒤 넘어온 주문」 띠에 쓴다. order_deadline_at은 KST ISO 문자열.
    arrival_time_text: str | None
    pickup_place: str | None = None  # [백엔드 추가] 261109 — FE 요청: 받는 곳
    order_deadline_at: str


class VisitsAdminOut(BaseModel):
    visits: list[VisitAdminOut]


@router.get("/visits", response_model=VisitsAdminOut,
            summary="API-MKT-08 방문 일정 목록 (마트 담당자·이장님, 최소 구현)")
async def admin_market_visits(
    account: AdminAccount = Depends(require_roles("MART_STAFF", "VILLAGE_HEAD")),
    db: AsyncSession = Depends(get_session),
):
    if account.role == DEVELOPER:  # [백엔드 추가] 261102 — 제작자는 모든 방문 일정
        stmt = select(MarketVisit)
    elif account.role == "MART_STAFF":
        if not account.mart_id:
            return VisitsAdminOut(visits=[])
        stmt = select(MarketVisit).where(MarketVisit.mart_id == account.mart_id)
    else:
        villages = await accessible_villages(db, account)
        village_ids = [str(v.village_id) for v in villages]
        stmt = select(MarketVisit).where(MarketVisit.village_id.in_(village_ids or ["-"]))
    visits = (await db.execute(stmt.order_by(MarketVisit.visit_date.desc()))).scalars().all()

    counts: dict[str, int] = {}
    if visits:
        rows = (await db.execute(
            select(MarketRequest.visit_id, MarketRequestItem.product_id, MarketRequestItem.product_name)
            .join(MarketRequest, MarketRequest.request_id == MarketRequestItem.request_id)
            .where(MarketRequest.visit_id.in_([v.visit_id for v in visits]),
                   # [백엔드 수정] 261030 — FE 요청: 취소된 품목은 처리할 게 남아있지 않으니 건수에서 뺀다
                   # [백엔드 수정] 261123 — FE 요청(FE-F23): 게시판(가져올 물건)과 같은 기준으로 맞춤.
                   # 품절(OUT_OF_STOCK)도 가져올 게 없어서 뺀다. PM 확정(11/12 FE-F23)
                   MarketRequestItem.item_status.notin_(("CANCELLED", "OUT_OF_STOCK"))))).all()
        seen: dict[str, set] = {}  # visit_id -> 그 방문에서 이미 센 물건(product_id, 없으면 이름)
        for vid, product_id, product_name in rows:
            key = product_id or product_name  # [백엔드 수정] 261123 같은 물건(product_id)은 한 번만. 말로 요청해 product_id 없으면 이름으로 구분
            kept = seen.setdefault(vid, set())
            if key not in kept:
                kept.add(key)
                counts[vid] = counts.get(vid, 0) + 1

    return VisitsAdminOut(visits=[
        VisitAdminOut(visit_id=v.visit_id, visit_date=v.visit_date, mart_name=v.mart_name,
                      status=visit_status(v), requested_item_count=counts.get(v.visit_id, 0),
                      arrival_time_text=v.arrival_time_text,  # [백엔드 추가] 261104
                      pickup_place=v.pickup_place,  # [백엔드 추가] 261109
                      order_deadline_at=to_kst_iso(v.order_deadline_at))
        for v in visits
    ])


# ── 주민별 수령 목록 (API-MKT-10) ─────────────────────────────
class PickupItemOut(BaseModel):
    item_id: str
    product_name: str | None
    requested_name: str | None
    quantity: int
    package_unit: str | None
    status: StatusOut
    receipt_note: str | None
    # [백엔드 추가] 261030 — FE 요청: 품목별 「분류 ▾」 필터용. 목록에 없는 품목(product_id 없음)은
    # null — 화면이 「그 밖에」로 묶는다.
    category: str | None


class ResidentPickupOut(BaseModel):
    pickup_label: str   # 이름 + 요청번호 끝 3자리 (옛 화면 호환, 그대로 둠)
    # [백엔드 추가] 261030 — FE 요청: 같은 사람의 여러 주문을 화면에서 묶어 보여주기 위한 필드들
    request_id: str
    submitted_at: str
    member_id: str
    member_name: str
    birth_year: int
    items: list[PickupItemOut]


class PickupSummaryOut(BaseModel):
    ready: int
    out_of_stock: int
    received: int
    not_received: int


class PickupListOut(BaseModel):
    residents: list[ResidentPickupOut]
    summary: PickupSummaryOut


@router.get("/visits/{visit_id}/pickup-list", response_model=PickupListOut,
            summary="API-MKT-10 주민별 수령 목록")
async def pickup_list(visit_id: str,
                      account: AdminAccount = Depends(require_roles("MART_STAFF", "VILLAGE_HEAD")),
                      db: AsyncSession = Depends(get_session)):
    visit = await _get_visit(db, account, visit_id)

    requests = (await db.execute(
        select(MarketRequest).where(MarketRequest.visit_id == visit.visit_id)
        .order_by(MarketRequest.submitted_at))).scalars().all()
    # MarketRequest.member_id 는 문자열, Member.member_id 는 UUID라 조회 전에 변환한다
    member_uuids = [uuid.UUID(r.member_id) for r in requests]
    members = {str(m.member_id): m for m in (await db.execute(
        select(Member).where(Member.member_id.in_(member_uuids or [uuid.uuid4()]))
    )).scalars().all()} if requests else {}
    # [백엔드 추가] 261030 — FE 요청: 품목 분류(category) 표시용. product_id 없는 줄(말로 요청한
    # 품목)은 못 찾아서 category가 그대로 None이 된다 — 화면이 「그 밖에」로 둔다.
    products = {p.product_id: p for p in (await db.execute(select(MarketProduct))).scalars().all()}

    residents = []
    summary = {"ready": 0, "out_of_stock": 0, "received": 0, "not_received": 0}
    for req in requests:
        items = (await db.execute(
            select(MarketRequestItem).where(MarketRequestItem.request_id == req.request_id)
            .order_by(MarketRequestItem.request_item_id))).scalars().all()
        if not items:
            continue
        member = members.get(req.member_id)
        name = decrypt_text(member.name) if member else "이름 없음"
        pickup_label = f"{name} ({req.request_id[-3:]})"
        out_items = []
        for i in items:
            code = i.item_status if i.item_status != "REQUESTED" else "SENT"   # 요청 마감 지난 방문이라 SENT로 본다
            out_items.append(PickupItemOut(
                item_id=i.request_item_id, product_name=i.product_name,
                requested_name=i.requested_name, quantity=i.quantity, package_unit=i.unit_note,
                status=StatusOut(code=code, label=ITEM_STATUS_LABELS.get(code, code)),
                receipt_note=i.mart_note,
                category=products[i.product_id].category if i.product_id in products else None))
            key = {"READY": "ready", "OUT_OF_STOCK": "out_of_stock",
                   "RECEIVED": "received", "NOT_RECEIVED": "not_received"}.get(i.item_status)
            if key:
                summary[key] += 1
        residents.append(ResidentPickupOut(
            pickup_label=pickup_label, request_id=req.request_id,
            submitted_at=to_kst_iso(req.submitted_at), member_id=req.member_id,
            member_name=name, birth_year=member.birth_date.year if member else 0,
            items=out_items))

    return PickupListOut(residents=residents, summary=PickupSummaryOut(**summary))


# ── 품목 회신: 준비 완료·품절 (API-MKT-11) ─────────────────────
class ReplyIn(BaseModel):
    item_ids: list[str]
    status: Literal["READY", "OUT_OF_STOCK"]
    mart_note: str | None = None
    # [백엔드 추가] 261013 — 품절(OUT_OF_STOCK)일 때 true면 다음 방문 장바구니에 그대로 재주문
    reorder: bool = False


class RepliesIn(BaseModel):
    replies: list[ReplyIn]


class RepliesOut(BaseModel):
    updated_item_count: int
    notified_count: int
    item_status_counts: dict[str, int]


async def _visit_item_status_counts(db: AsyncSession, visit_id: str) -> dict[str, int]:
    rows = (await db.execute(
        select(MarketRequestItem.item_status)
        .join(MarketRequest, MarketRequest.request_id == MarketRequestItem.request_id)
        .where(MarketRequest.visit_id == visit_id))).scalars().all()
    counts: dict[str, int] = {}
    for status in rows:
        counts[status] = counts.get(status, 0) + 1
    return counts


@router.post("/visits/{visit_id}/replies", response_model=RepliesOut,
             summary="API-MKT-11 품목 회신 (준비 완료·품절)", responses=_REPLIES_RESPONSES)
async def reply_items(visit_id: str, data: RepliesIn,
                      account: AdminAccount = Depends(require_roles("MART_STAFF")),
                      db: AsyncSession = Depends(get_session)):
    visit = await _get_visit(db, account, visit_id)
    if visit_status(visit).code == "OPEN":
        raise _visit_not_closed()

    all_item_ids = [i for r in data.replies for i in r.item_ids]
    if not all_item_ids:
        raise validation_failed([{"field": "replies", "reason": "no_item_ids"}])

    updated = 0
    notified = 0
    for reply in data.replies:
        for item_id in reply.item_ids:
            item = await db.get(MarketRequestItem, item_id, with_for_update=True)
            req = await db.get(MarketRequest, item.request_id) if item else None
            if item is None or req is None or req.visit_id != visit.visit_id:
                raise validation_failed([{"field": "item_ids", "reason": "not_found_in_visit"}])
            if item.item_status in ("RECEIVED", "NOT_RECEIVED"):
                raise _already_processed()
            if item.item_status == "CANCELLED":
                raise _cancelled_item_not_replyable()

            item.item_status = reply.status
            if reply.mart_note:
                item.mart_note = reply.mart_note
            item.item_version += 1
            updated += 1
            write_audit(db, stage="SAVE", actor_type="ADMIN", result="SUCCESS",
                        account_id=account.account_id, target_type="market_request_item",
                        target_id=item.request_item_id)

            if reply.status == "OUT_OF_STOCK":
                notified += 1   # 문자 발송은 아직 mock — 알려야 할 사람 수만 센다
                if reply.reorder:
                    member = await db.get(Member, uuid.UUID(req.member_id))
                    await _reorder_to_next_visit(
                        db, req.member_id, str(member.village_id) if member else None,
                        item.product_id, item.requested_name, item.quantity, item.unit_note)

    await db.commit()
    return RepliesOut(updated_item_count=updated, notified_count=notified,
                      item_status_counts=await _visit_item_status_counts(db, visit.visit_id))


# ── 수령 기록 (API-MKT-12) ─────────────────────────────────────
class ReceiptRecordIn(BaseModel):
    item_id: str
    result: Literal["received", "not_received"]
    received_quantity: int | None = None
    note: str | None = None
    # [백엔드 추가] 261013 — 미수령(not_received)일 때 true면 다음 방문 장바구니에 그대로 재주문
    reorder: bool = False


class ReceiptsIn(BaseModel):
    records: list[ReceiptRecordIn]


class ReceiptsOut(BaseModel):
    recorded_count: int
    item_status_counts: dict[str, int]


def _idempotency_key_of(idempotency_key: str) -> str:
    return f"idemp:market_receipts:{idempotency_key}"


async def _idempotency_replay(idempotency_key: str | None, payload: dict) -> dict | None:
    """[백엔드 추가] 261013 — 같은 키로 다른 내용이 다시 오면 막는다(IDEMPOTENCY_KEY_REUSED).
    같은 키·같은 내용이면 재처리하지 않고 저장해 둔 그 응답을 그대로 돌려준다 — 재주문처럼
    다시 실행하면 중복 저장되는 동작이 섞여 있어서, "다시 처리"가 아니라 "그대로 반복 응답"이어야 한다."""
    if not idempotency_key:
        return None
    digest = hashlib.sha256(_json.dumps(payload, sort_keys=True, default=str).encode()).hexdigest()
    cached = await redis_client.get(_idempotency_key_of(idempotency_key))
    if not cached:
        return None
    cached = _json.loads(cached)
    if cached["digest"] != digest:
        raise AppError("IDEMPOTENCY_KEY_REUSED", 409, "같은 Idempotency-Key, 다른 내용", "none",
                       ["잠시 뒤 다시 시도해 주세요."])
    return cached["response"]


async def _idempotency_save(idempotency_key: str | None, payload: dict, response: dict) -> None:
    if not idempotency_key:
        return
    digest = hashlib.sha256(_json.dumps(payload, sort_keys=True, default=str).encode()).hexdigest()
    await redis_client.set(_idempotency_key_of(idempotency_key),
                           _json.dumps({"digest": digest, "response": response}, default=str),
                           ex=24 * 3600)


@router.post("/visits/{visit_id}/receipts", response_model=ReceiptsOut,
             summary="API-MKT-12 수령 기록", responses=_RECEIPTS_RESPONSES)
async def record_receipts(visit_id: str, data: ReceiptsIn,
                          idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
                          account: AdminAccount = Depends(require_roles("MART_STAFF")),
                          db: AsyncSession = Depends(get_session)):
    payload = data.model_dump()
    replay = await _idempotency_replay(idempotency_key, payload)
    if replay is not None:
        return ReceiptsOut(**replay)

    visit = await _get_visit(db, account, visit_id)
    if visit_status(visit).code == "OPEN":
        raise _visit_not_closed()
    if not data.records:
        raise validation_failed([{"field": "records", "reason": "empty"}])

    recorded = 0
    for rec in data.records:
        item = await db.get(MarketRequestItem, rec.item_id, with_for_update=True)
        req = await db.get(MarketRequest, item.request_id) if item else None
        if item is None or req is None or req.visit_id != visit.visit_id:
            raise validation_failed([{"field": "item_id", "reason": "not_found_in_visit"}])
        if item.item_status not in ("READY", "OUT_OF_STOCK"):
            raise _item_not_replied()

        item.item_status = "RECEIVED" if rec.result == "received" else "NOT_RECEIVED"
        # [백엔드 수정] 261027 — 프론트 지적(FE→BE 7-3 Q2): 수령 기록이 회신 때 남긴 mart_note를
        # 통째로 덮어써서 품절 안내 등이 사라지던 문제. 기존 메모 뒤에 덧붙인다.
        note_parts = [item.mart_note] if item.mart_note else []
        if rec.received_quantity is not None:
            note_parts.append(f"수령 {rec.received_quantity}개")
        if rec.note:
            note_parts.append(rec.note)
        if note_parts:
            item.mart_note = " · ".join(note_parts)
        item.item_version += 1
        recorded += 1
        write_audit(db, stage="SAVE", actor_type="ADMIN", result="SUCCESS",
                    account_id=account.account_id, target_type="market_request_item",
                    target_id=item.request_item_id)

        if rec.result == "not_received" and rec.reorder:
            member = await db.get(Member, uuid.UUID(req.member_id))
            await _reorder_to_next_visit(
                db, req.member_id, str(member.village_id) if member else None,
                item.product_id, item.requested_name,
                rec.received_quantity or item.quantity, item.unit_note)

    await db.commit()
    result = ReceiptsOut(recorded_count=recorded,
                         item_status_counts=await _visit_item_status_counts(db, visit.visit_id))
    await _idempotency_save(idempotency_key, payload, result.model_dump())
    return result


# ── 상품 등록·수정 (마트 담당자, 지금까지 시드 스크립트로만 생겼던 상품) [백엔드 추가] 261125 ──
# 화면(공동구매 D-01)의 상품 분류 6종: 채소·과일·고기·유제품·생선·그 밖에 (자유 글자 — 그 밖의
# 분류가 생겨도 막지 않는다. 안 보내면 "그 밖에"로 둔다, scripts/seed_market.py와 같은 기본값).
DEFAULT_PRODUCT_CATEGORY = "그 밖에"


def _product_not_found() -> AppError:
    return AppError("RESOURCE_NOT_FOUND", 404, "상품을 찾을 수 없음", "retry", ["찾는 상품이 없어요."])


def _check_product_manage_mart(account: AdminAccount, mart_id: str | None) -> str:
    """상품을 등록·수정할 수 있는 마트인지 확인하고, 실제로 쓸 mart_id를 돌려준다.
    _check_visit_manage_access와 같은 규칙 — MART_STAFF는 자기 마트만, DEVELOPER는 지정한 마트."""
    if account.role == DEVELOPER:
        if not mart_id:
            raise validation_failed([{"field": "mart_id", "reason": "required_for_developer"}])
        return mart_id
    if account.role == "MART_STAFF" and account.mart_id:
        if mart_id and mart_id != account.mart_id:
            raise permission_denied()
        return account.mart_id
    raise permission_denied()


class ProductAdminOut(BaseModel):
    product_id: str
    mart_id: str | None
    product_name: str
    category: str | None
    spec_capacity: str | None
    spec_package: str | None
    spec_count: str | None
    spec_note: str | None
    price_hint: int | None
    is_active: bool
    expected_price_as_of: str | None


class ProductsAdminOut(BaseModel):
    products: list[ProductAdminOut]


def _product_admin_out(p: MarketProduct) -> ProductAdminOut:
    return ProductAdminOut(
        product_id=p.product_id, mart_id=p.mart_id, product_name=p.product_name,
        category=p.category, spec_capacity=p.spec_capacity, spec_package=p.spec_package,
        spec_count=p.spec_count, spec_note=p.spec_note, price_hint=p.price_hint,
        is_active=p.is_active,
        expected_price_as_of=to_kst_iso(p.expected_price_as_of) if p.expected_price_as_of else None)


@router.get("/products", response_model=ProductsAdminOut, summary="마트 상품 목록 (관리자)")
async def admin_market_products(
    include_inactive: bool = False,  # 숨긴(is_active=false) 상품도 볼지 — 관리 화면에서 되살릴 때 씀
    account: AdminAccount = Depends(require_roles("MART_STAFF")),
    db: AsyncSession = Depends(get_session),
):
    if account.role == DEVELOPER:
        stmt = select(MarketProduct)
    else:
        if not account.mart_id:
            return ProductsAdminOut(products=[])
        stmt = select(MarketProduct).where(MarketProduct.mart_id == account.mart_id)
    if not include_inactive:
        stmt = stmt.where(MarketProduct.is_active.is_(True))
    products = (await db.execute(
        stmt.order_by(MarketProduct.sort_order.asc().nulls_last(), MarketProduct.product_id))
    ).scalars().all()
    return ProductsAdminOut(products=[_product_admin_out(p) for p in products])


class ProductCreateIn(BaseModel):
    mart_id: str | None = None  # MART_STAFF는 안 보내도 됨(로그인한 계정의 마트로 채움). DEVELOPER는 필수
    product_name: str = Field(min_length=1, max_length=200)
    category: str | None = None
    spec_capacity: str | None = Field(default=None, max_length=60)
    spec_package: str | None = Field(default=None, max_length=60)
    spec_count: str | None = Field(default=None, max_length=60)
    spec_note: str | None = Field(default=None, max_length=200)
    price_hint: int | None = Field(default=None, ge=0)  # 참고 가격(원) — 결제 금액 아님


@router.post("/products", response_model=ProductAdminOut, summary="상품 등록")
async def create_product(data: ProductCreateIn,
                         account: AdminAccount = Depends(require_roles("MART_STAFF")),
                         db: AsyncSession = Depends(get_session)):
    mart_id = _check_product_manage_mart(account, data.mart_id)
    now = datetime.now(timezone.utc)
    product = MarketProduct(
        product_id=f"mkp_{uuid.uuid4().hex[:12]}", mart_id=mart_id, product_name=data.product_name,
        category=data.category or DEFAULT_PRODUCT_CATEGORY,
        spec_capacity=data.spec_capacity, spec_package=data.spec_package,
        spec_count=data.spec_count, spec_note=data.spec_note, price_hint=data.price_hint,
        is_active=True, is_virtual=False,  # 마트 담당자가 직접 올린 실제 상품 (가상 자료 아님)
        updated_by_account_id=str(account.account_id),
        expected_price_as_of=now if data.price_hint is not None else None)
    db.add(product)
    write_audit(db, stage="SAVE", actor_type="ADMIN", result="SUCCESS",
                account_id=account.account_id, target_type="market_product", target_id=product.product_id)
    await db.commit()
    return _product_admin_out(product)


class ProductUpdateIn(BaseModel):
    product_name: str | None = Field(default=None, min_length=1, max_length=200)
    category: str | None = None
    spec_capacity: str | None = Field(default=None, max_length=60)
    spec_package: str | None = Field(default=None, max_length=60)
    spec_count: str | None = Field(default=None, max_length=60)
    spec_note: str | None = Field(default=None, max_length=200)
    price_hint: int | None = Field(default=None, ge=0)
    is_active: bool | None = None  # false로 보내면 목록에서 숨김(삭제 대신 — 지난 주문의 상품명 표시는 그대로 남아야 함)


@router.patch("/products/{product_id}", response_model=ProductAdminOut, summary="상품 수정(숨기기 포함)")
async def update_product(product_id: str, data: ProductUpdateIn,
                         account: AdminAccount = Depends(require_roles("MART_STAFF")),
                         db: AsyncSession = Depends(get_session)):
    product = await db.get(MarketProduct, product_id)
    if product is None:
        raise _product_not_found()
    _check_product_manage_mart(account, product.mart_id)

    if data.product_name is not None:
        product.product_name = data.product_name
    if data.category is not None:
        product.category = data.category
    if "spec_capacity" in data.model_fields_set:
        product.spec_capacity = data.spec_capacity
    if "spec_package" in data.model_fields_set:
        product.spec_package = data.spec_package
    if "spec_count" in data.model_fields_set:
        product.spec_count = data.spec_count
    if "spec_note" in data.model_fields_set:
        product.spec_note = data.spec_note
    if "price_hint" in data.model_fields_set:
        product.price_hint = data.price_hint
        product.expected_price_as_of = datetime.now(timezone.utc) if data.price_hint is not None else None
    if data.is_active is not None:
        product.is_active = data.is_active
    product.updated_by_account_id = str(account.account_id)

    write_audit(db, stage="SAVE", actor_type="ADMIN", result="SUCCESS",
                account_id=account.account_id, target_type="market_product", target_id=product.product_id)
    await db.commit()
    return _product_admin_out(product)
