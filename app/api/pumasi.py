# ============================================================
# [백엔드 연동 추가]
# 품앗이 모집 정보를 조회하기 위한 백엔드 API
# 모델에서 호출하여 PostgreSQL의 품앗이 데이터를 제공
# ============================================================

from datetime import date, datetime

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_session
from app.core.kiosk import is_member, optional_session
from app.models.mvp import HelpRequest


router = APIRouter()

# 비회원에게 장소 대신 보여주는 문구
PLACE_HIDDEN_TEXT = "장소는 본인 확인 후 볼 수 있어요"


class PumasiTimeSlot(BaseModel):
    code: str
    label: str


class PumasiRequestStatus(BaseModel):
    code: str
    label: str


class PumasiHelpRequestOut(BaseModel):
    help_request_id: str
    request_version: int
    work_date: date
    time_slot: PumasiTimeSlot
    place: str
    task: str
    task_type: str
    equipment: str | None
    headcount: int
    applied_count: int
    request_status: PumasiRequestStatus
    apply_deadline_at: datetime


# [백엔드 연동 추가]
# 모델의 품앗이 목록 조회 요청을 받아 DB에서 데이터를 조회
@router.get(
    "/help-requests",
    response_model=list[PumasiHelpRequestOut],
    tags=["pumasi"],
    summary="품앗이 모집 목록 조회",
)
async def get_help_requests(
    session: dict | None = Depends(optional_session),
    db: AsyncSession = Depends(get_session),
):
    # [회원/비회원] 비회원(본인 확인 전)도 목록은 볼 수 있지만 자세한 장소(place)는 가려서 보여준다.
    show_place = is_member(session)

    result = await db.execute(
        select(HelpRequest).order_by(HelpRequest.work_date.asc())
    )

    rows = result.scalars().all()

    return [
        PumasiHelpRequestOut(
            help_request_id=row.help_request_id,
            request_version=row.request_version,
            work_date=row.work_date,
            time_slot=PumasiTimeSlot(
                code=row.time_slot_code,
                label=row.time_slot_label,
            ),
            place=row.place if show_place else PLACE_HIDDEN_TEXT,
            task=row.task,
            task_type=row.task_type,
            equipment=row.equipment,
            headcount=row.headcount,
            applied_count=row.applied_count,
            request_status=PumasiRequestStatus(
                code=row.request_status_code,
                label=row.request_status_label,
            ),
            apply_deadline_at=row.apply_deadline_at,
        )
        for row in rows
    ]


# 품앗이 상세 조회. 비회원은 목록과 같이 자세한 장소를 가려서 보여준다.
@router.get(
    "/help-requests/{help_request_id}",
    response_model=PumasiHelpRequestOut,
    tags=["pumasi"],
    summary="품앗이 모집 상세 조회",
)
async def get_help_request(
    help_request_id: str,
    session: dict | None = Depends(optional_session),
    db: AsyncSession = Depends(get_session),
):
    row = await db.get(HelpRequest, help_request_id)
    if row is None:
        from app.core.errors import AppError
        raise AppError("RESOURCE_NOT_FOUND", 404, "품앗이 모집을 찾을 수 없음", "retry",
                       ["찾는 내용이 없어요."])

    return PumasiHelpRequestOut(
        help_request_id=row.help_request_id,
        request_version=row.request_version,
        work_date=row.work_date,
        time_slot=PumasiTimeSlot(code=row.time_slot_code, label=row.time_slot_label),
        place=row.place if is_member(session) else PLACE_HIDDEN_TEXT,
        task=row.task,
        task_type=row.task_type,
        equipment=row.equipment,
        headcount=row.headcount,
        applied_count=row.applied_count,
        request_status=PumasiRequestStatus(
            code=row.request_status_code, label=row.request_status_label),
        apply_deadline_at=row.apply_deadline_at,
    )
