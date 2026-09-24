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
from app.models.mvp import HelpApplication, HelpRequest


router = APIRouter()

# 세부 장소를 볼 수 없는 사람에게 장소 대신 보여주는 문구
PLACE_HIDDEN_TEXT = "자세한 장소는 지원하신 뒤에 볼 수 있어요"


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
    # 세부 장소. 모집을 등록한 본인과 이 모집에 지원한 본인에게만 값이 있고, 그 외에는 null.
    # (본인 확인만 하고 지원하지 않은 회원, 비회원에게도 가린다)
    place_detail: str | None = None
    task: str
    task_type: str
    equipment: str | None
    headcount: int
    applied_count: int
    request_status: PumasiRequestStatus
    apply_deadline_at: datetime


async def visible_place_ids(db: AsyncSession, session: dict | None) -> set[str]:
    """세부 장소를 볼 수 있는 모집 ID들: 내가 등록한 모집 + 내가 지원(확정)한 모집.
    비회원이면 없음."""
    if not is_member(session):
        return set()
    member_id = session["member_id"]
    requested = (await db.execute(
        select(HelpRequest.help_request_id)
        .where(HelpRequest.requester_member_id == member_id))).scalars().all()
    applied = (await db.execute(
        select(HelpApplication.help_request_id)
        .where(HelpApplication.applicant_member_id == member_id,
               HelpApplication.application_status == "CONFIRMED"))).scalars().all()
    return set(requested) | set(applied)


def build_help_request_out(row: HelpRequest, can_see_place: bool) -> PumasiHelpRequestOut:
    return PumasiHelpRequestOut(
        help_request_id=row.help_request_id,
        request_version=row.request_version,
        work_date=row.work_date,
        time_slot=PumasiTimeSlot(code=row.time_slot_code, label=row.time_slot_label),
        place=row.place if can_see_place else PLACE_HIDDEN_TEXT,
        place_detail=row.place if can_see_place else None,
        task=row.task,
        task_type=row.task_type,
        equipment=row.equipment,
        headcount=row.headcount,
        applied_count=row.applied_count,
        request_status=PumasiRequestStatus(
            code=row.request_status_code, label=row.request_status_label),
        apply_deadline_at=row.apply_deadline_at,
    )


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
    # 목록은 비회원도 볼 수 있다. 세부 장소는 내가 등록했거나 지원한 모집에서만 보여준다.
    visible = await visible_place_ids(db, session)

    result = await db.execute(
        select(HelpRequest).order_by(HelpRequest.work_date.asc())
    )

    return [
        build_help_request_out(row, row.help_request_id in visible)
        for row in result.scalars().all()
    ]


# 품앗이 상세 조회 (API-HLP-17). 세부 장소(place_detail)는 등록한 본인과 지원한 본인에게만 보여준다.
# 요청자 이름·연락처와 다른 지원자 이름은 응답에 넣지 않는다.
@router.get(
    "/help-requests/{help_request_id}",
    response_model=PumasiHelpRequestOut,
    tags=["pumasi"],
    summary="API-HLP-17 품앗이 모집 상세 조회",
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

    visible = await visible_place_ids(db, session)
    return build_help_request_out(row, row.help_request_id in visible)
