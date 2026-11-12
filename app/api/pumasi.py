# ============================================================
# 품앗이 모집 조회 API (명세서 v15)
#   GET /api/help-requests                 모집 목록 (MVP-07 = API-HLP-03)
#   GET /api/help-requests/{requestId}     모집 내용 (MVP-08 = API-HLP-17)
# 모델(AI)과 프론트가 함께 쓴다.
#
# 장소 공개 기준 (명세 MVP-08)
#   place        : 공개 장소. 누구나 본다 (비회원 포함)
#   place_detail : 세부 위치. 모집을 등록한 본인과 이 모집에 지원(APPLIED)한 본인에게만 보인다.
#                  본인 확인만 하고 지원하지 않은 회원과 비회원에게는 null.
# 요청자 이름·연락처와 다른 지원자 이름은 주지 않는다.
# ============================================================

from datetime import date, datetime, timezone

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from app.core.help_rules import deadline_passed
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.crypto import decrypt_text  # [백엔드 추가] 261019
from app.core.db import get_session
from app.core.errors import AppError
from app.core.kiosk import is_member, optional_session
from app.models.mvp import HelpApplication, HelpRequest


router = APIRouter()

# 모델 쪽에서 쓰는 '지원 확정' 내부 코드. 명세의 APPLIED(지원 완료)와 같은 뜻이라 응답에는 명세 코드로 내보낸다.
APPLICATION_ACTIVE = "CONFIRMED"

STATUS_LABELS = {
    "RECRUITING": "모집 중",
    "FULL": "모집 완료",
    "CLOSED": "마감",
    "CANCELLED": "모집 취소",
    "COMPLETED": "완료",
}
APPLICATION_STATUS_LABELS = {
    "APPLIED": "지원 완료",
    "CANCELLED": "지원 취소",
    "ATTENDED": "참여 완료",
    "NO_SHOW": "불참",
}


class PumasiTimeSlot(BaseModel):
    code: str
    label: str


class PumasiStatus(BaseModel):
    code: str
    label: str


# 예전 이름(모델이 씀). status 와 같은 모양이다.
PumasiRequestStatus = PumasiStatus


def application_status_out(internal_code: str) -> PumasiStatus:
    """내부 코드(CONFIRMED)를 명세 코드(APPLIED)로 바꿔서 내보낸다."""
    code = "APPLIED" if internal_code == APPLICATION_ACTIVE else internal_code
    return PumasiStatus(code=code, label=APPLICATION_STATUS_LABELS.get(code, code))


class PumasiHelpRequestOut(BaseModel):
    help_request_id: str
    request_version: int
    work_date: date
    time_slot: PumasiTimeSlot
    # [백엔드 추가] 261112 — Front 재요청(v4): "HH:MM" 글자로 내려준다(초 단위 없이, FE가 보낸 형식과 같게).
    # 옛 모집 글은 이 칸 없이 time_slot만 있었으므로 null.
    start_time: str | None = None
    end_time: str | None = None
    place: str                          # 공개 장소 (누구나)
    place_detail: str | None = None     # 세부 위치 (요청자·지원한 본인만, 그 외 null)
    task: str
    task_type: str
    equipment: str | None
    other_notes: str | None = None
    headcount: int
    applied_count: int
    remaining_count: int                # 남은 자리 = 모집 인원 - 지원 인원 (저장값이 아니라 계산값)
    status: PumasiStatus                # 명세 v15 이름
    request_status: PumasiStatus        # 모델 호환용 (status 와 같은 값)
    apply_deadline_at: datetime
    my_application_status: PumasiStatus | None = None   # 본인 확인 후, 내가 지원한 적이 있을 때만
    # 본인 확인 후에만 (명세 HLP-03): 모집자 이름과, 나를 도와준 분의 모집인지
    requester_display_name: str | None = None
    helped_me: bool | None = None


class HelpBalanceOut(BaseModel):
    received: int
    given: int
    to_give: int


class PumasiListOut(BaseModel):
    personalized: bool                       # 본인 확인 후이면 true
    items: list[PumasiHelpRequestOut]
    help_balance: HelpBalanceOut | None = None   # 본인 확인 후에만
    next_cursor: str | None = None
    is_empty: bool


def effective_status(row: HelpRequest) -> PumasiStatus:
    """저장된 상태에 인원과 마감 시각을 반영한 지금의 상태.
    RECRUITING ⇄ FULL 은 인원으로, 지원 마감 시각이 지나면 CLOSED. 취소·완료는 그대로."""
    code = row.request_status_code
    if code not in ("CANCELLED", "COMPLETED"):
        if deadline_passed(row.apply_deadline_at):      # 마감 정각부터 마감 (지원·취소 공통)
            code = "CLOSED"
        elif row.applied_count >= row.headcount:
            code = "FULL"
        else:
            code = "RECRUITING"
    return PumasiStatus(code=code, label=STATUS_LABELS.get(code, code))


async def visible_place_ids(db: AsyncSession, session: dict | None) -> set[str]:
    """세부 위치를 볼 수 있는 모집 ID들: 내가 등록한 모집 + 내가 지원(APPLIED)한 모집. 비회원이면 없음."""
    if not is_member(session):
        return set()
    member_id = session["member_id"]
    requested = (await db.execute(
        select(HelpRequest.help_request_id)
        .where(HelpRequest.requester_member_id == member_id))).scalars().all()
    applied = (await db.execute(
        select(HelpApplication.help_request_id)
        .where(HelpApplication.applicant_member_id == member_id,
               HelpApplication.application_status == APPLICATION_ACTIVE))).scalars().all()
    return set(requested) | set(applied)


async def my_application_statuses(db: AsyncSession, session: dict | None) -> dict[str, PumasiStatus]:
    """모집 ID -> 내 지원 상태. 본인 확인 후에만 값이 있다. 여러 번 지원·취소했으면 가장 최근 것."""
    if not is_member(session):
        return {}
    rows = (await db.execute(
        select(HelpApplication)
        .where(HelpApplication.applicant_member_id == session["member_id"])
        .order_by(HelpApplication.applied_at))).scalars().all()
    return {r.help_request_id: application_status_out(r.application_status) for r in rows}


def build_help_request_out(row: HelpRequest, can_see_place_detail: bool,
                           my_status: PumasiStatus | None = None) -> PumasiHelpRequestOut:
    status = effective_status(row)
    return PumasiHelpRequestOut(
        help_request_id=row.help_request_id,
        request_version=row.request_version,
        work_date=row.work_date,
        time_slot=PumasiTimeSlot(code=row.time_slot_code, label=row.time_slot_label),
        start_time=row.start_time.strftime("%H:%M") if row.start_time else None,
        end_time=row.end_time.strftime("%H:%M") if row.end_time else None,
        place=row.place,
        place_detail=row.place_detail if can_see_place_detail else None,
        task=row.task,
        task_type=row.task_type,
        equipment=row.equipment,
        other_notes=row.other_notes,
        headcount=row.headcount,
        applied_count=row.applied_count,
        remaining_count=max(0, row.headcount - row.applied_count),
        status=status,
        request_status=status,
        apply_deadline_at=row.apply_deadline_at,
        my_application_status=my_status,
    )


async def help_balance_counts(db: AsyncSession, member_id: str) -> tuple[int, int]:
    """(받은 도움, 준 도움): 내 모집에 참여 완료(ATTENDED)된 지원 수 / 내가 참여 완료한 지원 수."""
    given = (await db.execute(
        select(HelpApplication.application_id)
        .where(HelpApplication.applicant_member_id == member_id,
               HelpApplication.application_status == "ATTENDED"))).scalars().all()
    received = (await db.execute(
        select(HelpApplication.application_id)
        .join(HelpRequest, HelpRequest.help_request_id == HelpApplication.help_request_id)
        .where(HelpRequest.requester_member_id == member_id,
               HelpApplication.application_status == "ATTENDED"))).scalars().all()
    return len(received), len(given)


@router.get(
    "/help-requests",
    response_model=PumasiListOut,
    tags=["pumasi"],
    summary="API-HLP-03 품앗이 모집 목록 (MVP-07)",
)
async def get_help_requests(
    work_date: date | None = Query(default=None),
    task_type: str | None = Query(default=None),
    time_slot: str | None = Query(default=None),
    include_full: bool = Query(default=False, description="true 면 인원이 다 찬 모집도 함께 준다"),
    limit: int = Query(default=50, ge=1, le=100),
    cursor: str | None = Query(default=None),
    session: dict | None = Depends(optional_session),
    db: AsyncSession = Depends(get_session),
):
    stmt = select(HelpRequest).order_by(HelpRequest.work_date.asc(),
                                        HelpRequest.help_request_id.asc())
    if work_date:
        stmt = stmt.where(HelpRequest.work_date == work_date)
    if task_type:
        stmt = stmt.where(HelpRequest.task_type == task_type)
    if time_slot:
        stmt = stmt.where(HelpRequest.time_slot_code == time_slot)
    # 단말이 속한 마을의 모집만 준다 (세션이 있을 때. 마을이 정해지지 않은 모집은 모두에게 보인다)
    if session and session.get("village_id"):
        stmt = stmt.where(or_(HelpRequest.village_id == str(session["village_id"]),
                              HelpRequest.village_id.is_(None)))
    rows = (await db.execute(stmt)).scalars().all()

    # 기본은 '지금 지원할 수 있는 모집(모집 중)'만. include_full=true 면 모집 완료(인원 참)도 포함한다.
    allowed = {"RECRUITING", "FULL"} if include_full else {"RECRUITING"}
    rows = [r for r in rows if effective_status(r).code in allowed]

    visible = await visible_place_ids(db, session)
    mine = await my_application_statuses(db, session)
    verified = is_member(session)

    helped_me_ids: set[str] = set()
    names: dict[str, str] = {}
    balance = None
    if verified:
        me = session["member_id"]
        # 나를 도와준 분 = 내 모집에 참여 완료(ATTENDED)한 지원자
        helped_me_ids = set((await db.execute(
            select(HelpApplication.applicant_member_id)
            .join(HelpRequest, HelpRequest.help_request_id == HelpApplication.help_request_id)
            .where(HelpRequest.requester_member_id == me,
                   HelpApplication.application_status == "ATTENDED"))).scalars().all())
        received, given = await help_balance_counts(db, me)
        balance = HelpBalanceOut(received=received, given=given, to_give=max(received - given, 0))
        # 모집자 이름 (본인 확인 후에만 준다)
        from app.models.mvp import Member
        import uuid as _uuid
        ids = []
        for r in rows:
            try:
                ids.append(_uuid.UUID(r.requester_member_id)) if r.requester_member_id else None
            except ValueError:
                pass
        if ids:
            names = {str(i): decrypt_text(n) for i, n in (await db.execute(
                select(Member.member_id, Member.name).where(Member.member_id.in_(ids)))).all()}
        # 정렬: ① 나를 도와준 분의 모집 → ② 나머지. 같은 그룹 안에서는 작업일 순 (이미 작업일 순으로 정렬됨)
        rows.sort(key=lambda r: 0 if r.requester_member_id in helped_me_ids else 1)

    start = int(cursor) if cursor and cursor.isdigit() else 0
    page = rows[start:start + limit]
    items = []
    for r in page:
        out = build_help_request_out(r, r.help_request_id in visible, mine.get(r.help_request_id))
        if verified:
            out.requester_display_name = names.get(r.requester_member_id or "")
            out.helped_me = r.requester_member_id in helped_me_ids
        items.append(out)
    return PumasiListOut(
        personalized=verified, items=items, help_balance=balance,
        next_cursor=str(start + limit) if start + limit < len(rows) else None,
        is_empty=len(rows) == 0)


@router.get(
    "/help-requests/{help_request_id}",
    response_model=PumasiHelpRequestOut,
    tags=["pumasi"],
    summary="API-HLP-17 품앗이 모집 내용 (MVP-08)",
)
async def get_help_request(
    help_request_id: str,
    session: dict | None = Depends(optional_session),
    db: AsyncSession = Depends(get_session),
):
    row = await db.get(HelpRequest, help_request_id)
    if row is None:
        raise AppError("RESOURCE_NOT_FOUND", 404, "품앗이 모집을 찾을 수 없음", "retry",
                       ["찾는 내용이 없어요."])

    visible = await visible_place_ids(db, session)
    mine = await my_application_statuses(db, session)
    return build_help_request_out(row, row.help_request_id in visible,
                                  mine.get(row.help_request_id))
