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
from app.models.mvp import HelpRequest


router = APIRouter()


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
    db: AsyncSession = Depends(get_session),
):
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
            place=row.place,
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
