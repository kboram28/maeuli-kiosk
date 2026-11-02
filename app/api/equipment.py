# ============================================================
# 농기계 API — PRD MA-FR-208(4.2 농기계 최소), 화면 MA-SC-11
#   GET  /api/equipment/sites                  공개 사업소 목록
#   GET  /api/equipment/sites/{site_id}/models 사업소 기종(보유 대수) 목록
#   POST /api/equipment/requests               신청 접수(회원)
#   GET  /api/me/equipment-requests            본인 신청 조회·상태
#
# 명세서 v15.3은 농기계를 범위 밖(MVP 이후)으로 뺐지만, PRD는 Must/G3 최소 요구로
# 유지했다 — 그 범위 충돌을 "진행"으로 결정하고 PRD 설계(기능 설명·입력/출력·예외 처리)대로 만든다.
#
# 신청은 바로 확정되지 않는다. 담당자가 가능/불가로 회신해야 상태가 정해진다(마트의
# READY/OUT_OF_STOCK 회신과 같은 원칙). "보유 대수"는 총 보유 수일 뿐 지금 바로
# 빌릴 수 있는 수량이 아니다 — PRD 예외 처리에 명시된 대로 화면에 그렇게 표시해야 한다.
# ============================================================

import uuid
from datetime import date, datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.admin_auth import DEVELOPER, require_roles
from app.core.db import get_session
from app.core.errors import AppError, validation_failed
from app.core.kiosk import require_member, require_valid_session
from app.models.mvp import AdminAccount, EquipmentModel, EquipmentRequest, EquipmentSite

router = APIRouter(tags=["equipment"])

STATUS_LABELS = {"PENDING": "담당자 확인 중", "CONFIRMED": "가능", "REJECTED": "불가"}


# ── 응답 모양 ─────────────────────────────────────────────
class SiteOut(BaseModel):
    site_id: str
    site_name: str
    contact: str | None = None


class SitesOut(BaseModel):
    items: list[SiteOut]


class ModelOut(BaseModel):
    model_id: str
    model_name: str
    owned_count: int  # 총 보유 대수. 지금 빌릴 수 있는 수량이 아님(가능 여부는 신청 뒤 담당자 회신으로 정해짐)


class ModelsOut(BaseModel):
    site_id: str
    items: list[ModelOut]


class RequestIn(BaseModel):
    site_id: str
    model_id: str
    desired_date: date = Field(description="YYYY-MM-DD")
    desired_time_text: str | None = Field(default=None, description="희망 시간(자유 텍스트)")
    note: str | None = Field(default=None, description="운용·수령 조건 등 전달할 내용")


class RequestOut(BaseModel):
    request_id: str
    site_id: str
    model_id: str
    desired_date: date
    desired_time_text: str | None
    note: str | None
    status: str
    status_label: str
    reply_reason: str | None
    created_at: datetime


class RequestsOut(BaseModel):
    items: list[RequestOut]


def _request_out(r: EquipmentRequest) -> RequestOut:
    return RequestOut(
        request_id=r.request_id, site_id=r.site_id, model_id=r.model_id,
        desired_date=r.desired_date, desired_time_text=r.desired_time_text, note=r.note,
        status=r.status, status_label=STATUS_LABELS.get(r.status, r.status),
        reply_reason=r.reply_reason, created_at=r.created_at,
    )


# ── 사업소·기종 조회 (본인 확인 전에도 가능) ─────────────────
@router.get("/equipment/sites", response_model=SitesOut, summary="공개 농기계 사업소 목록")
async def list_sites(state: dict = Depends(require_valid_session),
                     db: AsyncSession = Depends(get_session)):
    sites = (await db.execute(
        select(EquipmentSite).where(EquipmentSite.is_active.is_(True))
        .order_by(EquipmentSite.site_id)
    )).scalars().all()
    return SitesOut(items=[SiteOut(site_id=s.site_id, site_name=s.site_name, contact=s.contact)
                           for s in sites])


@router.get("/equipment/sites/{site_id}/models", response_model=ModelsOut,
            summary="사업소 기종(보유 대수) 목록")
async def list_models(site_id: str, state: dict = Depends(require_valid_session),
                      db: AsyncSession = Depends(get_session)):
    site = await db.get(EquipmentSite, site_id)
    if site is None or not site.is_active:
        raise AppError("RESOURCE_NOT_FOUND", 404, "사업소를 찾을 수 없음", "retry",
                       ["찾는 사업소가 없어요."])
    models = (await db.execute(
        select(EquipmentModel).where(EquipmentModel.site_id == site_id,
                                     EquipmentModel.is_active.is_(True))
        .order_by(EquipmentModel.model_id)
    )).scalars().all()
    return ModelsOut(site_id=site_id, items=[
        ModelOut(model_id=m.model_id, model_name=m.model_name, owned_count=m.owned_count)
        for m in models])


# ── 신청 접수 (회원) ───────────────────────────────────────
@router.post("/equipment/requests", response_model=RequestOut, status_code=201,
             summary="농기계 신청 접수")
async def create_request(data: RequestIn, member: dict = Depends(require_member),
                         db: AsyncSession = Depends(get_session)):
    model = await db.get(EquipmentModel, data.model_id)
    if model is None or not model.is_active or model.site_id != data.site_id:
        raise validation_failed([{"field": "model_id", "reason": "not_found"}],
                                "기종을 찾을 수 없음")
    if data.desired_date < date.today():
        raise validation_failed([{"field": "desired_date", "reason": "past_date"}],
                                "지난 날짜는 신청할 수 없음")

    member_id = member["member_id"]
    # PRD: 중복 없는 요청 ID — 같은 신청자가 같은 기종·날짜로 이미 대기/확정 중이면 새로 받지 않는다
    dup = (await db.execute(
        select(EquipmentRequest).where(
            EquipmentRequest.member_id == member_id,
            EquipmentRequest.model_id == data.model_id,
            EquipmentRequest.desired_date == data.desired_date,
            EquipmentRequest.status.in_(["PENDING", "CONFIRMED"]),
        )
    )).first()
    if dup:
        raise AppError("EQUIPMENT_DUPLICATE_REQUEST", 409, "같은 기종·날짜로 이미 신청됨", "none",
                       ["이미 같은 날짜로 신청해 두셨어요."])

    row = EquipmentRequest(
        request_id=f"eqreq_{uuid.uuid4().hex[:10]}", member_id=member_id,
        site_id=data.site_id, model_id=data.model_id, desired_date=data.desired_date,
        desired_time_text=data.desired_time_text, note=data.note, status="PENDING",
        created_at=datetime.now(timezone.utc),
    )
    db.add(row)
    await db.commit()
    return _request_out(row)


# ── 본인 신청 조회 ─────────────────────────────────────────
@router.get("/me/equipment-requests", response_model=RequestsOut, summary="본인 농기계 신청 조회")
async def my_requests(member: dict = Depends(require_member),
                      db: AsyncSession = Depends(get_session)):
    rows = (await db.execute(
        select(EquipmentRequest).where(EquipmentRequest.member_id == member["member_id"])
        .order_by(EquipmentRequest.created_at.desc())
    )).scalars().all()
    return RequestsOut(items=[_request_out(r) for r in rows])


# ── 농기계 담당자(관리자): 내 사업소 신청 조회·회신 ─────────────
# PRD: "담당 회신 근거·시각으로 가능/불가·변경 상태 기록". 마트 담당자의 READY/OUT_OF_STOCK
# 회신과 같은 원칙 — 담당자가 직접 가능/불가를 정하고, 그 근거(reason)를 남긴다.
class ReplyIn(BaseModel):
    decision: Literal["CONFIRMED", "REJECTED"]
    reason: str | None = None


@router.get("/admin/equipment/requests", response_model=RequestsOut,
            summary="내 사업소 농기계 신청 목록 (농기계 담당자)")
async def admin_list_requests(status: str | None = None,
                              account: AdminAccount = Depends(require_roles("EQUIPMENT_STAFF")),
                              db: AsyncSession = Depends(get_session)):
    stmt = select(EquipmentRequest).order_by(EquipmentRequest.created_at.desc())
    if account.role != DEVELOPER:  # [백엔드 수정] 261102 — 제작자는 모든 사업소
        if not account.equipment_site_id:
            return RequestsOut(items=[])
        stmt = stmt.where(EquipmentRequest.site_id == account.equipment_site_id)
    if status:
        stmt = stmt.where(EquipmentRequest.status == status)
    rows = (await db.execute(stmt)).scalars().all()
    return RequestsOut(items=[_request_out(r) for r in rows])


@router.post("/admin/equipment/requests/{request_id}/reply", response_model=RequestOut,
             summary="농기계 신청 가능/불가 회신 (농기계 담당자)")
async def admin_reply_request(request_id: str, body: ReplyIn,
                              account: AdminAccount = Depends(require_roles("EQUIPMENT_STAFF")),
                              db: AsyncSession = Depends(get_session)):
    row = await db.get(EquipmentRequest, request_id)
    # [백엔드 수정] 261102 — 제작자는 사업소 상관없이 회신할 수 있다
    if row is None or (account.role != DEVELOPER and row.site_id != account.equipment_site_id):
        raise AppError("RESOURCE_NOT_FOUND", 404, "신청을 찾을 수 없음", "retry",
                       ["찾는 신청이 없어요."])
    if row.status != "PENDING":
        raise AppError("ALREADY_PROCESSED", 409, "이미 회신한 신청", "none",
                       ["이미 처리한 신청이에요."])

    row.status = body.decision
    row.reply_reason = body.reason
    row.reply_at = datetime.now(timezone.utc)
    row.replied_by_account_id = str(account.account_id)
    await db.commit()
    return _request_out(row)
