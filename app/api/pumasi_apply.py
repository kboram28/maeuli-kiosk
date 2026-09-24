# ============================================================
# [백엔드 연동 추가]
# 품앗이 모집 생성 / 지원 / 지원 내역 조회 / 취소 / 변경 API
# 모델(AI)이 app/ai/services/pumasi_service.py 에서 호출한다.
# [회원 전용] 모두 본인 확인이 끝난 회원 세션(Authorization: Bearer)이 필요하다.
# 신청자는 요청에 적힌 member_id 가 아니라 세션의 회원으로 정한다 (다른 사람 이름으로 지원하는 것을 막기 위함).
# ============================================================

from datetime import date, datetime, timezone

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.pumasi import PumasiHelpRequestOut, build_help_request_out
from app.core.db import get_session
from app.core.errors import AppError
from app.core.kiosk import require_member
from app.models.mvp import HelpApplication, HelpRequest


router = APIRouter()

TIME_SLOT_LABELS = {"MORNING": "오전", "AFTERNOON": "오후", "ALL_DAY": "종일"}


class TimeSlotIn(BaseModel):
    code: str
    label: str | None = None


class HelpRequestCreateIn(BaseModel):
    work_date: date
    time_slot: TimeSlotIn | str
    place: str
    task: str
    task_type: str = "ETC"
    equipment: str | None = None
    headcount: int
    apply_deadline_at: datetime


class HelpApplyIn(BaseModel):
    member_id: str | None = None
    mode: str = "submit"
    request_version: int | None = None
    confirmed: bool = True
    replace_application_id: str | None = None
    note: str | None = None


class HelpChangeIn(BaseModel):
    member_id: str | None = None   # 무시됨: 회원은 세션으로 정한다 (모델 호환용으로만 남김)
    # 바꿀 기존 지원. 지원 번호(old_application_id) 또는 그 지원의 모집 번호(old_help_request_id) 중 하나를 보낸다.
    old_application_id: str | None = None
    old_help_request_id: str | None = None
    new_help_request_id: str
    # 새로 지원할 '모집'의 버전 (지원서의 버전이 아니다). 모집 정보가 그 사이 바뀌었는지 확인하는 값
    request_version: int | None = None


class HelpCancelIn(BaseModel):
    member_id: str | None = None


class MyScheduleItemOut(PumasiHelpRequestOut):
    """내 확정 일정: 모집 정보 + 그 모집에 낸 내 지원 번호(충돌 시 기존 지원을 바꾸는 데 필요)."""
    application_id: str


class PumasiApplicationOut(BaseModel):
    application_id: str
    help_request_id: str
    applicant_member_id: str
    applied_request_version: int
    application_status: str
    note: str | None
    replaced_application_id: str | None
    cancelled_at: datetime | None
    applied_at: datetime
    updated_at: datetime


def _to_request_out(row: HelpRequest) -> PumasiHelpRequestOut:
    # 이 파일의 API 는 모집 등록자 본인 또는 지원한 본인만 호출하므로 세부 장소를 보여줘도 된다
    return build_help_request_out(row, can_see_place=True)


def _to_app_out(row: HelpApplication) -> PumasiApplicationOut:
    return PumasiApplicationOut(
        application_id=row.application_id,
        help_request_id=row.help_request_id,
        applicant_member_id=row.applicant_member_id,
        applied_request_version=row.applied_request_version,
        application_status=row.application_status,
        note=row.note,
        replaced_application_id=row.replaced_application_id,
        cancelled_at=row.cancelled_at,
        applied_at=row.applied_at,
        updated_at=row.updated_at,
    )


def _not_found(what: str) -> AppError:
    return AppError("RESOURCE_NOT_FOUND", 404, f"{what}을(를) 찾을 수 없음",
                    "retry", ["찾는 내용이 없어요."])


def _conflict(code: str, message: str, sentence: str) -> AppError:
    return AppError(code, 409, message, "reprompt", [sentence])


async def _next_id(db: AsyncSession, column, prefix: str) -> str:
    ids = (await db.execute(select(column))).scalars().all()
    nums = [int(i[len(prefix):]) for i in ids
            if i.startswith(prefix) and i[len(prefix):].isdigit()]
    return f"{prefix}{max(nums, default=0) + 1:03d}"


def _refresh_status(req: HelpRequest) -> None:
    if req.applied_count >= req.headcount:
        req.request_status_code, req.request_status_label = "CLOSED", "모집 완료"
    else:
        req.request_status_code, req.request_status_label = "RECRUITING", "모집 중"


async def _apply(db: AsyncSession, help_request_id: str, member_id: str,
                 request_version: int | None, note: str | None,
                 replaced: str | None = None) -> HelpApplication:
    req = await db.get(HelpRequest, help_request_id, with_for_update=True)
    if req is None:
        raise _not_found("품앗이 모집")
    if request_version is not None and request_version != req.request_version:
        raise AppError("VERSION_CONFLICT", 409, "모집 정보가 변경됨", "reprompt",
                       ["모집 내용이 바뀌었어요."], latest_version=req.request_version)
    if req.request_status_code != "RECRUITING" or req.applied_count >= req.headcount:
        raise _conflict("REQUEST_CLOSED", "모집이 마감됨", "이미 마감된 품앗이예요.")
    if req.apply_deadline_at < datetime.now(timezone.utc):
        raise _conflict("DEADLINE_PASSED", "신청 기한 경과", "신청 기간이 지났어요.")
    dup = (await db.execute(select(HelpApplication).where(
        HelpApplication.help_request_id == help_request_id,
        HelpApplication.applicant_member_id == member_id,
        HelpApplication.application_status == "CONFIRMED"))).scalar_one_or_none()
    if dup is not None:
        raise _conflict("ALREADY_APPLIED", "이미 지원함", "이미 지원한 품앗이예요.")

    now = datetime.now(timezone.utc)
    application = HelpApplication(
        application_id=await _next_id(db, HelpApplication.application_id, "HA"),
        help_request_id=help_request_id,
        applicant_member_id=member_id,
        applied_request_version=req.request_version,
        application_status="CONFIRMED",
        note=note,
        replaced_application_id=replaced,
        applied_at=now,
        updated_at=now,
    )
    db.add(application)
    req.applied_count += 1
    _refresh_status(req)
    await db.flush()
    return application


async def _cancel(db: AsyncSession, application: HelpApplication) -> None:
    req = await db.get(HelpRequest, application.help_request_id, with_for_update=True)
    now = datetime.now(timezone.utc)
    application.application_status = "CANCELLED"
    application.cancelled_at = now
    application.updated_at = now
    if req is not None:
        req.applied_count = max(0, req.applied_count - 1)
        _refresh_status(req)


async def _find_my_confirmed(db: AsyncSession, member_id: str, *,
                             application_id: str | None = None,
                             help_request_id: str | None = None) -> HelpApplication:
    """내가 낸 확정(CONFIRMED) 지원을 지원 번호 또는 모집 번호로 찾는다. 없거나 남의 것이면 '없음'."""
    stmt = select(HelpApplication).where(
        HelpApplication.applicant_member_id == member_id,
        HelpApplication.application_status == "CONFIRMED")
    if application_id:
        stmt = stmt.where(HelpApplication.application_id == application_id)
    elif help_request_id:
        stmt = stmt.where(HelpApplication.help_request_id == help_request_id)
    else:
        raise AppError("VALIDATION_FAILED", 400, "기존 지원 정보 필요", "reprompt",
                       ["입력한 내용을 다시 확인해 주세요."],
                       field_errors=[{"field": "old_application_id", "reason": "missing"}])
    old = (await db.execute(stmt.with_for_update())).scalars().first()
    if old is None:
        raise _not_found("기존 지원 내역")
    return old


async def _replace(db: AsyncSession, member_id: str, old: HelpApplication,
                   new_help_request_id: str, request_version: int | None,
                   note: str | None) -> HelpApplication:
    """한 트랜잭션에서 새 지원을 만들고 기존 지원을 취소한다. 새 지원이 실패하면 기존 지원은 그대로 남는다."""
    if old.help_request_id == new_help_request_id:
        raise _conflict("ALREADY_APPLIED", "같은 모집으로는 바꿀 수 없음", "이미 지원한 품앗이예요.")
    new = await _apply(db, new_help_request_id, member_id, request_version, note,
                       old.application_id)
    await _cancel(db, old)
    return new


@router.post("/help-requests", response_model=PumasiHelpRequestOut, status_code=201,
             tags=["pumasi"], summary="품앗이 모집 생성")
async def create_help_request(data: HelpRequestCreateIn,
                              member: dict = Depends(require_member),
                              db: AsyncSession = Depends(get_session)):
    if data.headcount < 1:
        raise AppError("VALIDATION_FAILED", 400, "headcount는 1 이상이어야 함", "reprompt",
                       ["인원은 1명 이상이어야 해요."],
                       field_errors=[{"field": "headcount", "reason": "invalid"}])
    slot = (data.time_slot if isinstance(data.time_slot, TimeSlotIn)
            else TimeSlotIn(code=data.time_slot))
    row = HelpRequest(
        help_request_id=await _next_id(db, HelpRequest.help_request_id, "HR"),
        request_version=1,
        work_date=data.work_date,
        time_slot_code=slot.code,
        time_slot_label=slot.label or TIME_SLOT_LABELS.get(slot.code, slot.code),
        place=data.place,
        task=data.task,
        task_type=data.task_type,
        equipment=data.equipment,
        headcount=data.headcount,
        applied_count=0,
        request_status_code="RECRUITING",
        request_status_label="모집 중",
        apply_deadline_at=data.apply_deadline_at,
        requester_member_id=member["member_id"],  # 세부 장소를 등록자 본인에게 보여주기 위해 저장
    )
    db.add(row)
    await db.commit()
    return _to_request_out(row)


@router.post("/help-requests/{help_request_id}/applications",
             response_model=PumasiApplicationOut, status_code=201,
             tags=["pumasi"], summary="품앗이 지원")
async def apply_help_request(help_request_id: str, data: HelpApplyIn,
                             member: dict = Depends(require_member),
                             db: AsyncSession = Depends(get_session)):
    member_id = member["member_id"]
    if data.replace_application_id:
        # 명세(API-HLP-05): 겹치는 기존 지원을 이 지원으로 바꾼다 = 기존 지원 취소 + 새 지원을 한 트랜잭션으로
        old = await _find_my_confirmed(db, member_id,
                                       application_id=data.replace_application_id)
        application = await _replace(db, member_id, old, help_request_id,
                                     data.request_version, data.note)
    else:
        application = await _apply(db, help_request_id, member_id,
                                   data.request_version, data.note)
    await db.commit()
    return _to_app_out(application)


@router.get("/help-applications", response_model=list[PumasiApplicationOut],
            tags=["pumasi"], summary="품앗이 지원 내역 조회")
async def list_help_applications(status: str | None = None,
                                 member: dict = Depends(require_member),
                                 db: AsyncSession = Depends(get_session)):
    stmt = select(HelpApplication).where(
        HelpApplication.applicant_member_id == member["member_id"])
    if status:
        stmt = stmt.where(HelpApplication.application_status == status)
    rows = (await db.execute(stmt.order_by(HelpApplication.applied_at))).scalars().all()
    return [_to_app_out(r) for r in rows]


@router.get("/help-applications/my", response_model=list[MyScheduleItemOut],
            tags=["pumasi"], summary="내 확정 품앗이 일정 조회")
async def my_help_schedule(status: str = "CONFIRMED",
                           member: dict = Depends(require_member),
                           db: AsyncSession = Depends(get_session)):
    stmt = (select(HelpRequest, HelpApplication.application_id)
            .join(HelpApplication,
                  HelpApplication.help_request_id == HelpRequest.help_request_id)
            .where(HelpApplication.applicant_member_id == member["member_id"],
                   HelpApplication.application_status == status)
            .order_by(HelpRequest.work_date))
    rows = (await db.execute(stmt)).all()
    return [MyScheduleItemOut(**_to_request_out(r).model_dump(), application_id=aid)
            for r, aid in rows]


@router.post("/help-applications/change", response_model=PumasiApplicationOut,
             tags=["pumasi"], summary="품앗이 지원 변경(기존 취소 후 신규 지원)")
async def change_help_application(data: HelpChangeIn,
                                  member: dict = Depends(require_member),
                                  db: AsyncSession = Depends(get_session)):
    member_id = member["member_id"]
    old = await _find_my_confirmed(db, member_id,
                                   application_id=data.old_application_id,
                                   help_request_id=data.old_help_request_id)
    new = await _replace(db, member_id, old, data.new_help_request_id,
                         data.request_version, None)
    await db.commit()
    return _to_app_out(new)


@router.post("/help-applications/{application_id}/cancellations",
             response_model=PumasiApplicationOut,
             tags=["pumasi"], summary="품앗이 지원 취소 (명세 경로)")
@router.patch("/help-applications/{application_id}/cancel",
              response_model=PumasiApplicationOut,
              tags=["pumasi"], summary="품앗이 지원 취소")
async def cancel_help_application(application_id: str,
                                  data: HelpCancelIn | None = None,
                                  member: dict = Depends(require_member),
                                  db: AsyncSession = Depends(get_session)):
    application = await db.get(HelpApplication, application_id, with_for_update=True)
    # 내 지원 내역이 아니면 '없는 내역' 으로 처리 (남의 지원을 취소하거나 존재 여부를 알아내지 못하게)
    if application is None or application.applicant_member_id != member["member_id"]:
        raise _not_found("지원 내역")
    if application.application_status != "CONFIRMED":
        raise _conflict("ALREADY_CANCELLED", "이미 취소된 지원", "이미 취소된 지원이에요.")
    await _cancel(db, application)
    await db.commit()
    return _to_app_out(application)
