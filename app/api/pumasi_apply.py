# ============================================================
# 품앗이 모집 등록 / 지원 / 취소 / 변경 / 내 지원 내역 / 결과 보고 API (명세서 v15)
#   POST /api/help-requests                              모집 등록          (MVP-15 = API-HLP-02)
#   POST /api/help-requests/{id}/applications            지원·미리보기      (MVP-09 = API-HLP-05)
#   GET  /api/me/help-applications                       내 지원 내역        (MVP-10)
#   POST /api/help-applications/{id}/cancellations       지원 취소          (MVP-14 = API-HLP-07)
#   POST /api/help-requests/{id}/completion              결과 보고·정정      (MVP-16 = API-HLP-12)
#   (모델 호환) GET /help-applications, GET /help-applications/my,
#              POST /help-applications/change, PATCH /help-applications/{id}/cancel
# [회원 전용] 모두 본인 확인이 끝난 회원 세션(Authorization: Bearer + X-Kiosk-Key)이 필요하다.
# 신청자는 요청에 적힌 member_id 가 아니라 세션의 회원으로 정한다 (다른 사람 이름으로 지원하는 것을 막기 위함).
# ============================================================

import json
import uuid
from datetime import date, datetime, time, timedelta, timezone
from typing import Literal

from fastapi import APIRouter, Depends, Response
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.pumasi import (
    APPLICATION_ACTIVE,
    PumasiHelpRequestOut,
    PumasiStatus,
    PumasiTimeSlot,
    STATUS_LABELS,
    application_status_out,
    build_help_request_out,
    effective_status,
)
from app.api.drafts import normalize_help
from app.core.app_config import get_config_bool
from app.core.help_rules import (correctable_until, correctable_until_map, deadline_hour_label,
                                 deadline_passed, display_names, help_deadline_for,
                                 pumasi_time_slot_code, pumasi_time_validation_error,
                                 pumasi_times_overlap)
from app.core.db import get_session
from app.core.drafts import load_draft, save_draft
from app.core.errors import AppError
from app.core.input_limits import MAX_HEADCOUNT  # [백엔드 추가] 261222 — 보안 점검 4
from app.core.kiosk import require_member
from app.core.text_parse import parse_time_slot
from app.core.time import KST, now_kst, to_kst_iso
from app.models.mvp import HelpApplication, HelpRequest, HelpRequestEvent, Member


router = APIRouter()

# [백엔드 수정] 261112 — Front 재요청(v4 🟡4): EVENING 추가(시작·끝 시간으로 재계산될 때만 나옴)
TIME_SLOT_LABELS = {"MORNING": "오전", "AFTERNOON": "오후", "ALL_DAY": "종일", "EVENING": "저녁"}


# ── 입력 ─────────────────────────────────────────────────────
class TimeSlotIn(BaseModel):
    code: str
    label: str | None = None


class HelpRequestCreateIn(BaseModel):
    # 터치 경로는 항목을 직접 보내고, 음성 경로는 초안 번호(draft_id)만 보낸다. 한 요청에 둘을 섞으면 VALIDATION_FAILED.
    draft_id: str | None = None
    work_date: date | None = None
    time_slot: TimeSlotIn | str | None = None
    # [백엔드 추가] 261112 — Front 재요청(v4): 시작·끝 시간("HH:MM"). 안 보내면 time_slot만 저장(옛 방식).
    start_time: time | None = None
    end_time: time | None = None
    # [백엔드 추가] 261201 — AI 담당 요청(프롬프트 인젝션 점검 중 발견): FE 터치 입력 기준(40자)에 맞춰 상한을 건다.
    place: str | None = Field(default=None, max_length=40)
    place_detail: str | None = None
    task: str | None = Field(default=None, max_length=40)
    task_type: str = "ETC"
    equipment: str | None = None
    other_notes: str | None = None
    headcount: int | None = None
    # 명세는 서버가 정한다(작업일 하루 전 18:00). 모델 호환을 위해 보내오면 그 값을 쓴다.
    apply_deadline_at: datetime | None = None
    confirmed: bool | None = None


class HelpApplyIn(BaseModel):
    member_id: str | None = None   # 무시됨: 회원은 세션으로 정한다 (모델 호환용으로만 남김)
    mode: Literal["preview", "submit"] = "submit"
    request_version: int | None = None
    confirmed: bool | None = None
    replace_application_id: str | None = None
    note: str | None = None


class HelpChangeIn(BaseModel):
    member_id: str | None = None   # 무시됨
    # 바꿀 기존 지원. 지원 번호(old_application_id) 또는 그 지원의 모집 번호(old_help_request_id) 중 하나
    old_application_id: str | None = None
    old_help_request_id: str | None = None
    new_help_request_id: str
    # 새로 지원할 '모집'의 버전 (지원서의 버전이 아니다)
    request_version: int | None = None


class HelpCancelIn(BaseModel):
    member_id: str | None = None   # 무시됨
    reason: str | None = None


class AttendanceIn(BaseModel):
    application_id: str
    attended: bool


class CompletionIn(BaseModel):
    mode: Literal["report", "correct"] = "report"
    results: list[AttendanceIn]
    confirmed: bool | None = None


# ── 출력 ─────────────────────────────────────────────────────
class RequestBriefOut(BaseModel):
    applied_count: int
    headcount: int
    status: PumasiStatus


class PumasiApplicationOut(BaseModel):
    application_id: str
    status: PumasiStatus                   # 명세: APPLIED / CANCELLED / ATTENDED / NO_SHOW
    replaced_application_id: str | None
    request: RequestBriefOut
    # ↓ 모델 호환용 (기존 필드)
    help_request_id: str
    applicant_member_id: str
    applied_request_version: int
    application_status: str                # 내부 코드 (CONFIRMED = 명세의 APPLIED)
    note: str | None
    cancelled_at: datetime | None
    applied_at: datetime
    updated_at: datetime


class MyScheduleItemOut(PumasiHelpRequestOut):
    """내 확정 일정: 모집 정보 + 그 모집에 낸 내 지원 번호(충돌 시 기존 지원을 바꾸는 데 필요)."""
    application_id: str


class MyRequestItemOut(BaseModel):
    """내가 등록한 모집 한 건 (내 기록). 지원자 이름·연락처는 주지 않고 인원 수만 준다."""
    help_request_id: str
    task: str
    task_type: str
    work_date: date
    time_slot: PumasiTimeSlot
    # [백엔드 추가] 261112 — Front 재요청(v4)
    start_time: str | None = None
    end_time: str | None = None
    place: str
    place_detail: str | None     # 내가 등록한 것이므로 세부 위치도 보인다
    headcount: int
    applied_count: int
    remaining_count: int
    status: PumasiStatus
    apply_deadline_at: datetime
    correctable_until: str | None = None   # 결과 정정 기한 (한국 시간 +09:00). 결과 보고 전이면 null


class MyApplicationItemOut(BaseModel):
    application_id: str
    help_request_id: str
    task: str
    work_date: date
    time_slot: PumasiTimeSlot
    # [백엔드 추가] 261112 — Front 재요청(v4): "HH:MM" 글자로("요청" 등록 쪽과 같은 형식)
    start_time: str | None = None
    end_time: str | None = None
    place: str
    status: PumasiStatus
    applied_at: datetime
    apply_deadline_at: str           # 모집에 저장된 지원 마감 시각 그대로 (다시 계산하지 않음, 한국 시간 +09:00)


# ── 공통 도구 ─────────────────────────────────────────────────
def _not_found(what: str) -> AppError:
    return AppError("RESOURCE_NOT_FOUND", 404, f"{what}을(를) 찾을 수 없음",
                    "retry", ["찾는 내용이 없어요."])


def _err(code: str, http: int, message: str, sentence: str, action: str = "reprompt",
         **kw) -> AppError:
    return AppError(code, http, message, action, [sentence], **kw)


# 키오스크 팝업(Figma P-07 · P-08)에 그대로 쓰는 문장이다. 제목과 버튼 이름은 화면이 정한다.
def _help_not_open() -> AppError:
    return AppError("HELP_NOT_OPEN", 409, "모집 중이 아닌 품앗이", "reprompt",
                    ["지금은 참여할 수 없는 품앗이예요.", "다른 모집을 확인해 주세요."])


async def _deadline_error(db: AsyncSession, cancelling: bool) -> AppError:
    """지원 마감(작업일 하루 전 마감 시각) 뒤. 이장님은 품앗이에 관여하지 않으므로 안내는 none."""
    at = await deadline_hour_label(db)
    if cancelling:
        return AppError("HELP_DEADLINE_PASSED", 409, "지원 마감 이후에는 취소할 수 없음", "none",
                        [f"작업일 전날 {at}가 지나 취소할 수 없어요."])
    return AppError("HELP_DEADLINE_PASSED", 409, "지원 마감이 지남", "none",
                    [f"작업일 전날 {at}에 마감됐어요.", "다른 모집을 확인해 주세요."])


def _confirmation_required() -> AppError:
    return _err("CONFIRMATION_REQUIRED", 400, "사용자 확인이 필요함", "확인해 주세요.")


def record_event(db: AsyncSession, help_request_id: str, change_type: str,
                 member_id: str | None, reason: str | None = None, detail: dict | None = None) -> None:
    """모집 변경 이력을 남긴다 (내 품앗이 상세의 change_history)."""
    db.add(HelpRequestEvent(
        event_id=f"hre_{uuid.uuid4().hex[:12]}", help_request_id=help_request_id,
        occurred_at=datetime.now(timezone.utc), change_type=change_type,
        changed_by_member_id=member_id, reason=reason,
        detail=json.dumps(detail, ensure_ascii=False, default=str) if detail else None))


async def _next_id(db: AsyncSession, column, prefix: str) -> str:
    ids = (await db.execute(select(column))).scalars().all()
    nums = [int(i[len(prefix):]) for i in ids
            if i.startswith(prefix) and i[len(prefix):].isdigit()]
    return f"{prefix}{max(nums, default=0) + 1:03d}"


def _refresh_status(req: HelpRequest) -> None:
    """지원 인원이 바뀔 때 모집 중 ⇄ 모집 완료를 다시 정한다 (취소·완료된 모집은 그대로)."""
    if req.request_status_code in ("CANCELLED", "COMPLETED"):
        return
    code = "FULL" if req.applied_count >= req.headcount else "RECRUITING"
    req.request_status_code, req.request_status_label = code, STATUS_LABELS[code]
    req.updated_at = datetime.now(timezone.utc)   # 인원이 바뀐 시각 (현황 화면 갱신 판단용)


def _slots_overlap(a: HelpRequest, b: HelpRequest) -> bool:
    """같은 날 두 모집의 시간대가 겹치는가. (🟡6) 실제 시작·끝 시간이 둘 다 있으면 그걸로 비교한다."""
    return pumasi_times_overlap(a.start_time, a.end_time, a.time_slot_code,
                                b.start_time, b.end_time, b.time_slot_code)


def _brief(req: HelpRequest, application_id: str | None) -> dict:
    return {
        "application_id": application_id,
        "help_request_id": req.help_request_id,
        "work_date": req.work_date.isoformat(),
        "time_slot": {"code": req.time_slot_code, "label": req.time_slot_label},
        "place": req.place,
        "task": req.task,
        "requester_display_name": None,   # 요청자 이름은 주지 않는다
    }


async def _app_out(db: AsyncSession, application: HelpApplication) -> PumasiApplicationOut:
    req = await db.get(HelpRequest, application.help_request_id)
    return PumasiApplicationOut(
        application_id=application.application_id,
        status=application_status_out(application.application_status),
        replaced_application_id=application.replaced_application_id,
        request=RequestBriefOut(applied_count=req.applied_count, headcount=req.headcount,
                                status=effective_status(req)),
        help_request_id=application.help_request_id,
        applicant_member_id=application.applicant_member_id,
        applied_request_version=application.applied_request_version,
        application_status=application.application_status,
        note=application.note, cancelled_at=application.cancelled_at,
        applied_at=application.applied_at, updated_at=application.updated_at)


async def _conflicts(db: AsyncSession, member_id: str, req: HelpRequest) -> list[tuple]:
    """같은 날 겹치는 시간대에 내가 이미 지원(APPLIED)한 것들 [(지원, 모집)]. 이 모집에 이미 지원한 것도 포함."""
    rows = (await db.execute(
        select(HelpApplication, HelpRequest)
        .join(HelpRequest, HelpRequest.help_request_id == HelpApplication.help_request_id)
        .where(HelpApplication.applicant_member_id == member_id,
               HelpApplication.application_status == APPLICATION_ACTIVE,
               HelpRequest.work_date == req.work_date))).all()
    return [(a, r) for a, r in rows if _slots_overlap(r, req)]


def _slot_duplicate(existing: tuple, req: HelpRequest) -> AppError:
    a, r = existing
    same = r.help_request_id == req.help_request_id
    return _err("SLOT_DUPLICATE_APPLICATION", 409,
                "같은 날 같은 시간대에 이미 지원한 품앗이가 있음",
                "이미 지원한 품앗이예요." if same else "같은 시간에 이미 지원한 품앗이가 있어요.",
                details={"existing": _brief(r, a.application_id), "new": _brief(req, None)})


async def _find_my_confirmed(db: AsyncSession, member_id: str, *,
                             application_id: str | None = None,
                             help_request_id: str | None = None) -> HelpApplication:
    """내가 낸 지원(APPLIED)을 지원 번호 또는 모집 번호로 찾는다. 없거나 남의 것이면 '없음'."""
    stmt = select(HelpApplication).where(
        HelpApplication.applicant_member_id == member_id,
        HelpApplication.application_status == APPLICATION_ACTIVE)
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


async def _cancel(db: AsyncSession, application: HelpApplication) -> None:
    req = await db.get(HelpRequest, application.help_request_id, with_for_update=True)
    now = datetime.now(timezone.utc)
    application.application_status = "CANCELLED"
    application.cancelled_at = now
    application.updated_at = now
    if req is not None:
        req.applied_count = max(0, req.applied_count - 1)
        _refresh_status(req)


async def _apply(db: AsyncSession, help_request_id: str, member_id: str,
                 request_version: int | None, note: str | None,
                 replace_application_id: str | None = None) -> HelpApplication:
    """지원 저장. 모집 행을 잠그고 상태·마감·버전·본인 모집·인원·겹침을 검사한다."""
    # [백엔드 추가] 261030 — BE-058: 겹침 검사(_conflicts)는 "내가 지원한 다른 모집" 행을 읽기만
    # 하고 잠그지 않는다. 같은 회원이 겹치는 시간대의 서로 다른 모집 두 곳에 동시에 지원하면
    # 각 요청이 자기 모집 행만 잠가서 서로의 변경을 못 보고 둘 다 겹침 검사를 통과할 수 있다.
    # 회원 행을 먼저 잠가서 같은 회원의 지원 요청을 전역으로 직렬화한다.
    await db.get(Member, member_id, with_for_update=True)
    req = await db.get(HelpRequest, help_request_id, with_for_update=True)
    if req is None:
        raise _not_found("품앗이 모집")

    status = effective_status(req).code
    if status in ("CANCELLED", "COMPLETED"):
        raise _help_not_open()
    if status == "CLOSED":
        raise await _deadline_error(db, cancelling=False)
    if request_version is not None and request_version != req.request_version:
        raise AppError("VERSION_CONFLICT", 409, "모집 정보가 변경됨", "reprompt",
                       ["모집 내용이 바뀌었어요."], latest_version=req.request_version)
    if req.requester_member_id and req.requester_member_id == member_id:
        raise _err("SELF_PARTICIPATION", 422, "자기 품앗이 모집에는 지원할 수 없음",
                   "내가 만든 품앗이에는 지원할 수 없어요.")
    if status == "FULL":
        raise _err("HELP_FULL", 409, "정원이 이미 참", "인원이 다 찼어요.")

    # 같은 날 겹치는 시간대에 이미 지원한 것이 있으면, 새 지원으로 바꾸겠다고 고른 것(replace)만 허용한다
    for existing in await _conflicts(db, member_id, req):
        if existing[0].application_id != replace_application_id:
            raise _slot_duplicate(existing, req)

    now = datetime.now(timezone.utc)
    application = HelpApplication(
        application_id=await _next_id(db, HelpApplication.application_id, "HA"),
        help_request_id=help_request_id, applicant_member_id=member_id,
        applied_request_version=req.request_version, application_status=APPLICATION_ACTIVE,
        note=note, replaced_application_id=replace_application_id,
        applied_at=now, updated_at=now)
    db.add(application)
    req.applied_count += 1
    _refresh_status(req)
    await db.flush()
    return application


async def _replace(db: AsyncSession, member_id: str, old: HelpApplication,
                   new_help_request_id: str, request_version: int | None,
                   note: str | None) -> HelpApplication:
    """한 트랜잭션에서 새 지원을 만들고 기존 지원을 취소한다. 새 지원이 실패하면 기존 지원은 그대로 남는다."""
    if old.help_request_id == new_help_request_id:
        raise _err("SLOT_DUPLICATE_APPLICATION", 409, "같은 모집으로는 바꿀 수 없음",
                   "이미 지원한 품앗이예요.")
    new = await _apply(db, new_help_request_id, member_id, request_version, note,
                       old.application_id)
    await _cancel(db, old)
    return new


# ── 모집 등록 (MVP-15) ────────────────────────────────────────
@router.post("/help-requests", response_model=None, status_code=201,
             tags=["pumasi"], summary="API-HLP-02 품앗이 모집 확정 (MVP-15)")
async def create_help_request(data: HelpRequestCreateIn, response: Response,
                              member: dict = Depends(require_member),
                              db: AsyncSession = Depends(get_session)):
    if data.confirmed is False:
        raise _confirmation_required()

    direct = {"work_date": data.work_date, "time_slot": data.time_slot, "place": data.place,
              "task": data.task, "headcount": data.headcount}
    draft = None

    if data.draft_id:
        # ── 음성 경로: 초안을 확인한 뒤 저장한다 ──
        if any(v is not None for v in direct.values()):
            raise AppError("VALIDATION_FAILED", 400, "draft_id 와 항목을 함께 보낼 수 없음", "reprompt",
                           ["입력한 내용을 다시 확인해 주세요."],
                           field_errors=[{"field": "draft_id", "reason": "draft_id_and_fields_both"}])
        if data.confirmed is not True:
            raise _confirmation_required()
        draft = await load_draft(member["session_id"], data.draft_id)
        if draft is None or draft["type"] != "help_request":
            raise _err("RESOURCE_NOT_FOUND", 404, "초안이 만료되었거나 없음",
                       "처음부터 다시 말씀해 주세요.", "retry")
        if draft["status"] == "submitted":
            # 같은 draft_id 로 다시 확정해도 처음 결과를 돌려준다
            existing = await db.get(HelpRequest, draft["result"]["id"])
            response.status_code = 200
            return {**build_help_request_out(existing, True).model_dump(mode="json"),
                    "sentences": ["모집 글을 올렸어요."]}
        norm, invalid, missing = normalize_help(draft["slots"], now_kst().date())
        if any(i["field"] == "work_date" for i in invalid):
            raise _err("INVALID_WORK_DATE", 422, "확인하는 사이 날짜가 지나 마감을 둘 수 없음",
                       "작업 날짜를 다시 정해 주세요.")
        if missing or invalid:
            raise _err("DRAFT_INCOMPLETE", 422, "필수값이 남아 있음", "빠진 내용이 있어요.")
        values = dict(work_date=norm["work_date"], slot=TimeSlotIn(code=norm["time_slot"]),
                      start_time=norm.get("start_time"), end_time=norm.get("end_time"),
                      place=norm["place"], place_detail=norm["place_detail"], task=norm["task"],
                      task_type=norm["task_type"], equipment=norm["equipment"] or "없음",
                      other_notes=norm["other_notes"], headcount=norm["headcount"],
                      deadline=await help_deadline_for(db, norm["work_date"]))
    else:
        # ── 터치 경로: 항목을 직접 보낸다 ──
        errors = [{"field": k, "reason": "missing"} for k, v in direct.items() if v in (None, "")]
        if errors:
            raise AppError("VALIDATION_FAILED", 400, "필수값 누락 또는 형식 오류", "reprompt",
                           ["입력한 내용을 다시 확인해 주세요."], field_errors=errors)
        if data.headcount < 1:
            raise AppError("VALIDATION_FAILED", 400, "headcount는 1 이상이어야 함", "reprompt",
                           ["인원은 1명 이상이어야 해요."],
                           field_errors=[{"field": "headcount", "reason": "invalid"}])
        if data.headcount > MAX_HEADCOUNT:  # [백엔드 추가] 261222 — 보안 점검 4
            raise AppError("VALIDATION_FAILED", 400, f"headcount는 {MAX_HEADCOUNT} 이하여야 함", "reprompt",
                           [f"인원은 {MAX_HEADCOUNT}명까지 모집할 수 있어요."],
                           field_errors=[{"field": "headcount", "reason": "too_large"}])
        if data.work_date <= now_kst().date():
            # [백엔드 수정] 261104 — Front 요청: 화면(HelpRecruitScreen.jsx)의 빨간 글씨 안내와
            # 문장을 맞춤("내일 이후" → "내일부터"가 덜 헷갈림)
            raise _err("INVALID_WORK_DATE", 422, "작업일은 내일 이후여야 함",
                       "날짜는 내일부터 고를 수 있어요.")  # [AI 수정] 261104
        slot = (data.time_slot if isinstance(data.time_slot, TimeSlotIn)
                else TimeSlotIn(code=data.time_slot))
        # [백엔드 추가] 261112 — Front 발견(HR001 code="AM"): time_slot.code가 서버 검사 없이
        # 그대로 저장되던 구멍. 시작·끝 시간으로 다시 정해지는 경우(아래)는 제외하고, 직접 보낸
        # 코드는 반드시 MORNING·AFTERNOON·ALL_DAY 중 하나여야 한다(EVENING은 시간 계산에서만 나옴).
        if parse_time_slot(slot.code) is None and not (data.start_time and data.end_time):
            raise AppError("VALIDATION_FAILED", 400, "time_slot 값이 올바르지 않음", "reprompt",
                           ["시간대를 다시 확인해 주세요."],
                           field_errors=[{"field": "time_slot", "reason": "must_be_morning_afternoon_or_all_day"}])
        values = dict(work_date=data.work_date, slot=slot,
                      start_time=data.start_time, end_time=data.end_time,
                      place=data.place,
                      place_detail=data.place_detail, task=data.task, task_type=data.task_type,
                      equipment=data.equipment, other_notes=data.other_notes,
                      headcount=data.headcount,
                      # 지원 마감은 작업일 하루 전 18:00 (KST). 보내오면 그 값을 쓴다.
                      deadline=data.apply_deadline_at or await help_deadline_for(db, data.work_date))

    # [백엔드 추가] 261112 — Front 재요청(v4 🟡4~5): 시작·끝 시간이 오면 검사하고, 거기서 time_slot을
    # 다시 정한다(터치·음성 경로 공통). 둘 다 없으면(옛 방식) time_slot 글자를 그대로 쓴다.
    start_time, end_time = values.get("start_time"), values.get("end_time")
    if start_time and end_time:
        reason = pumasi_time_validation_error(start_time, end_time)
        if reason:
            raise AppError("VALIDATION_FAILED", 400, "시작·끝 시간 형식 오류", "reprompt",
                           ["시작·끝 시간을 다시 확인해 주세요."],
                           field_errors=[{"field": "start_time", "reason": reason}])
        code = pumasi_time_slot_code(start_time, end_time)
        values["slot"] = TimeSlotIn(code=code, label=TIME_SLOT_LABELS.get(code, code))
    elif start_time or end_time:
        raise AppError("VALIDATION_FAILED", 400, "시작·끝 시간은 둘 다 와야 함", "reprompt",
                       ["시작 시간과 끝 시간을 같이 알려주세요."],
                       field_errors=[{"field": "start_time", "reason": "both_required"}])

    slot = values["slot"]
    row = HelpRequest(
        help_request_id=await _next_id(db, HelpRequest.help_request_id, "HR"),
        request_version=1, work_date=values["work_date"],
        time_slot_code=slot.code,
        time_slot_label=slot.label or TIME_SLOT_LABELS.get(slot.code, slot.code),
        start_time=values.get("start_time"), end_time=values.get("end_time"),
        place=values["place"], place_detail=values["place_detail"],
        task=values["task"], task_type=values["task_type"],
        equipment=values["equipment"], other_notes=values["other_notes"],
        headcount=values["headcount"], applied_count=0,
        request_status_code="RECRUITING", request_status_label=STATUS_LABELS["RECRUITING"],
        apply_deadline_at=values["deadline"],
        requester_member_id=member["member_id"],
        village_id=member["village_id"], updated_at=datetime.now(timezone.utc),
    )
    db.add(row)
    await db.flush()
    record_event(db, row.help_request_id, "CREATED", member["member_id"])
    await db.commit()

    if draft is not None:
        draft["status"] = "submitted"
        draft["result"] = {"type": "help_request", "id": row.help_request_id, "status": "RECRUITING",
                           "created_at": datetime.now(timezone.utc).isoformat()}
        await save_draft(member["session_id"], draft, int(member.get("ttl_sec") or 600))
    return {**build_help_request_out(row, can_see_place_detail=True).model_dump(mode="json"),
            "sentences": ["모집 글을 올렸어요."]}


# ── 지원 / 미리보기 (MVP-09) ──────────────────────────────────
@router.post("/help-requests/{help_request_id}/applications",
             response_model=None, status_code=201,
             tags=["pumasi"], summary="API-HLP-05 품앗이 지원·미리보기 (MVP-09)")
async def apply_help_request(help_request_id: str, data: HelpApplyIn, response: Response,
                             member: dict = Depends(require_member),
                             db: AsyncSession = Depends(get_session)):
    member_id = member["member_id"]

    if data.mode == "preview":
        # 저장하지 않고, 지원할 수 있는지와 겹치는 지원이 있는지만 알려 준다 (5.8.1 ①)
        req = await db.get(HelpRequest, help_request_id)
        if req is None:
            raise _not_found("품앗이 모집")
        status = effective_status(req).code
        conflicts = await _conflicts(db, member_id, req)
        first = conflicts[0] if conflicts else None
        response.status_code = 200   # 미리보기는 저장하지 않으므로 200
        return {
            "mode": "preview",
            "checks": {
                "slot_duplicate": bool(conflicts),
                "capacity_ok": req.applied_count < req.headcount,
                "deadline_ok": status not in ("CLOSED", "CANCELLED", "COMPLETED"),
            },
            "conflict": ({"existing": _brief(first[1], first[0].application_id),
                          "new": _brief(req, None)} if first else None),
        }

    if data.confirmed is False:
        raise _confirmation_required()

    if data.replace_application_id:
        # 명세(5.8.1 ②-A): 겹치는 기존 지원을 이 지원으로 바꾼다 = 기존 지원 취소 + 새 지원을 한 트랜잭션으로
        old = await _find_my_confirmed(db, member_id, application_id=data.replace_application_id)
        application = await _replace(db, member_id, old, help_request_id,
                                     data.request_version, data.note)
    else:
        application = await _apply(db, help_request_id, member_id,
                                   data.request_version, data.note)
    await db.commit()
    return await _app_out(db, application)


# ── 내 지원 내역 (MVP-10) ─────────────────────────────────────
@router.get("/me/help-applications", response_model=dict, tags=["pumasi"],
            summary="MVP-10 내 지원 내역")
async def my_help_applications(status: str | None = None, limit: int = 20,
                               member: dict = Depends(require_member),
                               db: AsyncSession = Depends(get_session)):
    stmt = (select(HelpApplication, HelpRequest)
            .join(HelpRequest, HelpRequest.help_request_id == HelpApplication.help_request_id)
            .where(HelpApplication.applicant_member_id == member["member_id"])
            .order_by(HelpApplication.applied_at.desc()))
    if status:
        stmt = stmt.where(HelpApplication.application_status ==
                          (APPLICATION_ACTIVE if status == "APPLIED" else status))
    rows = (await db.execute(stmt.limit(max(1, min(limit, 100))))).all()
    items = [MyApplicationItemOut(
        application_id=a.application_id, help_request_id=r.help_request_id, task=r.task,
        work_date=r.work_date,
        time_slot=PumasiTimeSlot(code=r.time_slot_code, label=r.time_slot_label),
        start_time=r.start_time.strftime("%H:%M") if r.start_time else None,
        end_time=r.end_time.strftime("%H:%M") if r.end_time else None,
        place=r.place, status=application_status_out(a.application_status),
        applied_at=a.applied_at, apply_deadline_at=r.apply_deadline_at.astimezone(KST).isoformat()) for a, r in rows]   # 저장값 그대로(초 미만 포함)
    return {"items": items, "is_empty": len(items) == 0}


# ── 내 품앗이 기록: 받은 도움 / 준 도움 (API-HLP-04) ───────────────
@router.get("/me/help-balance", tags=["pumasi"], summary="API-HLP-04 내 품앗이 기록")
async def my_help_balance(limit: int = 4, member: dict = Depends(require_member),
                          db: AsyncSession = Depends(get_session)):
    """받은 도움(내 모집에 참여 완료된 지원 수) · 준 도움(내가 참여 완료한 지원 수) · 갚을 품앗이.
    완료 처리(결과 보고) 전의 지원은 세지 않는다. 상대방의 이름은 알 수 없어 counterpart_display_name 은 null."""
    me = member["member_id"]
    given_rows = (await db.execute(
        select(HelpApplication, HelpRequest)
        .join(HelpRequest, HelpRequest.help_request_id == HelpApplication.help_request_id)
        .where(HelpApplication.applicant_member_id == me,
               HelpApplication.application_status == "ATTENDED"))).all()
    received_rows = (await db.execute(
        select(HelpApplication, HelpRequest)
        .join(HelpRequest, HelpRequest.help_request_id == HelpApplication.help_request_id)
        .where(HelpRequest.requester_member_id == me,
               HelpApplication.application_status == "ATTENDED"))).all()
    received, given = len(received_rows), len(given_rows)
    to_give = max(received - given, 0)

    recent = [(r.work_date, r.help_request_id, "helper", r.task) for _, r in given_rows] + \
             [(r.work_date, r.help_request_id, "requester", r.task) for _, r in received_rows]
    recent.sort(reverse=True)
    sentence = ("갚을 품앗이가 없어요." if to_give == 0 else f"갚을 품앗이가 {to_give}번 있어요.")
    return {
        "received": received, "given": given, "to_give": to_give,
        "recent": [{"help_request_id": hid, "role": role, "counterpart_display_name": None,
                    "work_date": wd.isoformat(), "task": task}
                   for wd, hid, role, task in recent[:max(1, min(limit, 20))]],
        "sentences": [sentence],
    }


# ── 내가 등록한 모집 (내 기록) ────────────────────────────────
@router.get("/me/help-requests", response_model=dict, tags=["pumasi"],
            summary="내가 등록한 품앗이 모집 (내 기록)")
async def my_help_requests(status: str | None = None, limit: int = 20,
                           member: dict = Depends(require_member),
                           db: AsyncSession = Depends(get_session)):
    """모집을 등록하면 '내 기록'에서 내가 등록한 기록을 볼 수 있다. 최근 작업일부터."""
    rows = (await db.execute(
        select(HelpRequest).where(HelpRequest.requester_member_id == member["member_id"])
        .order_by(HelpRequest.work_date.desc(), HelpRequest.help_request_id.desc())
    )).scalars().all()
    items = []
    for r in rows:
        st = effective_status(r)
        if status and st.code != status:
            continue
        items.append(MyRequestItemOut(
            help_request_id=r.help_request_id, task=r.task, task_type=r.task_type,
            work_date=r.work_date,
            time_slot=PumasiTimeSlot(code=r.time_slot_code, label=r.time_slot_label),
            start_time=r.start_time.strftime("%H:%M") if r.start_time else None,
            end_time=r.end_time.strftime("%H:%M") if r.end_time else None,
            place=r.place, place_detail=r.place_detail, headcount=r.headcount,
            applied_count=r.applied_count,
            remaining_count=max(0, r.headcount - r.applied_count),
            status=st, apply_deadline_at=r.apply_deadline_at))
    limit = max(1, min(limit, 100))
    total = len(items)
    items = items[:limit]
    until = await correctable_until_map(db, [i.help_request_id for i in items])   # 한 번에 (N+1 방지)
    for i in items:
        i.correctable_until = to_kst_iso(until[i.help_request_id])
    return {"total_count": total, "items": items}


# ── 모델 호환: 기존 경로 ──────────────────────────────────────
@router.get("/help-applications", response_model=list[PumasiApplicationOut],
            tags=["pumasi"], summary="품앗이 지원 내역 조회 (모델 호환)")
async def list_help_applications(status: str | None = None,
                                 member: dict = Depends(require_member),
                                 db: AsyncSession = Depends(get_session)):
    stmt = select(HelpApplication).where(
        HelpApplication.applicant_member_id == member["member_id"])
    if status:
        stmt = stmt.where(HelpApplication.application_status ==
                          (APPLICATION_ACTIVE if status == "APPLIED" else status))
    rows = (await db.execute(stmt.order_by(HelpApplication.applied_at))).scalars().all()
    return [await _app_out(db, r) for r in rows]


@router.get("/help-applications/my", response_model=list[MyScheduleItemOut],
            tags=["pumasi"], summary="내 확정 품앗이 일정 조회 (모델 호환)")
async def my_help_schedule(status: str = "CONFIRMED",
                           member: dict = Depends(require_member),
                           db: AsyncSession = Depends(get_session)):
    status = APPLICATION_ACTIVE if status == "APPLIED" else status
    rows = (await db.execute(
        select(HelpRequest, HelpApplication.application_id)
        .join(HelpApplication, HelpApplication.help_request_id == HelpRequest.help_request_id)
        .where(HelpApplication.applicant_member_id == member["member_id"],
               HelpApplication.application_status == status)
        .order_by(HelpRequest.work_date))).all()
    # 내 일정이므로 세부 위치도 보여도 된다(내가 지원한 모집)
    return [MyScheduleItemOut(**build_help_request_out(r, True).model_dump(), application_id=aid)
            for r, aid in rows]


@router.post("/help-applications/change", response_model=PumasiApplicationOut,
             tags=["pumasi"], summary="품앗이 지원 변경 (모델 호환: 기존 취소 후 신규 지원)")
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
    return await _app_out(db, new)


# ── 지원 취소 (MVP-14) ────────────────────────────────────────
@router.post("/help-applications/{application_id}/cancellations",
             response_model=PumasiApplicationOut,
             tags=["pumasi"], summary="API-HLP-07 품앗이 지원 취소 (MVP-14)")
@router.patch("/help-applications/{application_id}/cancel",
              response_model=PumasiApplicationOut,
              tags=["pumasi"], summary="품앗이 지원 취소 (모델 호환)")
async def cancel_help_application(application_id: str,
                                  data: HelpCancelIn | None = None,
                                  member: dict = Depends(require_member),
                                  db: AsyncSession = Depends(get_session)):
    application = await db.get(HelpApplication, application_id)
    if application is None:
        raise _not_found("지원 내역")
    # 모집 행을 먼저 잠근다 (같은 모집의 지원·마감·취소가 동시에 들어와도 순서대로 처리)
    req = await db.get(HelpRequest, application.help_request_id, with_for_update=True)
    await db.refresh(application, with_for_update=True)
    if application.applicant_member_id != member["member_id"]:
        raise _err("OWNER_MISMATCH", 403, "본인 소유가 아닌 지원", "내 지원만 취소할 수 있어요.", "none")
    if application.application_status != APPLICATION_ACTIVE:
        raise _err("ALREADY_PROCESSED", 409, "이미 처리된 지원", "이미 처리된 지원이에요.", "none")
    if req.request_status_code == "COMPLETED" or deadline_passed(req.apply_deadline_at):
        raise await _deadline_error(db, cancelling=True)
    await _cancel(db, application)
    await db.commit()
    return await _app_out(db, application)


# ── 결과 보고 / 정정 (MVP-16) ─────────────────────────────────
@router.post("/help-requests/{help_request_id}/completion", tags=["pumasi"],
             summary="API-HLP-12 품앗이 결과 보고·정정 (MVP-16)")
async def complete_help_request(help_request_id: str, data: CompletionIn,
                                member: dict = Depends(require_member),
                                db: AsyncSession = Depends(get_session)):
    req = await db.get(HelpRequest, help_request_id, with_for_update=True)
    if req is None:
        raise _not_found("품앗이 모집")
    # 결과 보고는 모집을 등록한 요청자만 한다
    if not req.requester_member_id or req.requester_member_id != member["member_id"]:
        raise _err("OWNER_MISMATCH", 403, "요청자만 결과를 보고할 수 있음",
                   "내가 만든 품앗이만 보고할 수 있어요.", "none")
    if data.confirmed is not True:
        raise _confirmation_required()

    def invalid(field: str, reason: str) -> AppError:
        return AppError("VALIDATION_FAILED", 400, "필수값 누락 또는 형식 오류", "reprompt",
                        ["입력한 내용을 다시 확인해 주세요."],
                        field_errors=[{"field": field, "reason": reason}])

    now = datetime.now(timezone.utc)
    apps = (await db.execute(
        select(HelpApplication).where(HelpApplication.help_request_id == help_request_id)
        # [백엔드 수정] 정렬 없이 조회해서 같은 보고를 다시 불러올 때 순서가 흔들리던 것.
        # applied_at 이 같은 시드 데이터도 있어서 application_id 를 함께 정렬 기준으로 둔다.
        .order_by(HelpApplication.applied_at, HelpApplication.application_id)
    )).scalars().all()
    by_id = {a.application_id: a for a in apps}
    given = {r.application_id: r.attended for r in data.results}
    if len(given) != len(data.results):
        raise invalid("results", "duplicate_application_id")

    async def result_of() -> dict:
        # 명세 본문(attended_count, no_show_count, results[])과 요약 카드(counted[])의 모양을 함께 준다
        attended = [a for a in apps if a.application_status == "ATTENDED"]
        reported = [a for a in apps if a.application_status in ("ATTENDED", "NO_SHOW")]
        names = await display_names(db, [a.applicant_member_id for a in reported])
        return {"status": {"code": "COMPLETED", "label": STATUS_LABELS["COMPLETED"]},
                "mode": data.mode,
                "attended_count": len(attended),
                "no_show_count": sum(1 for a in apps if a.application_status == "NO_SHOW"),
                "results": [{"application_id": a.application_id,
                             "applicant_display_name": names.get(a.applicant_member_id, "이웃"),
                             "attended": a.application_status == "ATTENDED"} for a in reported],
                "correctable_until": to_kst_iso(await correctable_until(db, help_request_id)),
                "counted": [{"application_id": a.application_id} for a in attended]}

    if data.mode == "report":
        if req.request_status_code == "COMPLETED":
            # [명세 API-HLP-12] 같은 내용의 report 재요청은 오류 없이 처음 결과를 돌려준다
            reported = {a.application_id: a.application_status == "ATTENDED" for a in apps
                        if a.application_status in ("ATTENDED", "NO_SHOW")}
            if given == reported:
                return await result_of()
            raise _err("ALREADY_PROCESSED", 409, "이미 완료 처리된 품앗이",
                       "이미 결과를 보고했어요.", "none")
        if req.request_status_code == "CANCELLED":
            # [명세 API-HLP-12] 취소된 모집은 ALREADY_PROCESSED
            raise _err("ALREADY_PROCESSED", 409, "취소된 품앗이", "취소된 품앗이예요.", "none")
        # 작업일 전에는 결과를 보고할 수 없다. 시연 서버만 설정값으로 끌 수 있다.
        if (now_kst().date() < req.work_date
                and not await get_config_bool(db, "help.allow_completion_before_work_date")):
            raise invalid("work_date", "before_work_date")
        active = {a.application_id for a in apps if a.application_status == APPLICATION_ACTIVE}
        # 지원(APPLIED) 상태인 지원 전부에 대해 참석 여부를 받아야 한다
        if set(given) != active:
            raise invalid("results", "must_cover_all_applied_applications")
    else:
        if req.request_status_code != "COMPLETED" or req.completed_at is None:
            raise invalid("mode", "not_completed_yet")
        until = await correctable_until(db, help_request_id)
        if until is not None and now_kst() > until:
            # [명세 API-HLP-12] 정정 기간이 지난 correct 는 ALREADY_PROCESSED
            raise _err("ALREADY_PROCESSED", 409, "정정 기간이 지남",
                       "결과를 고칠 수 있는 기간이 지났어요.", "none")
        reported = {a.application_id for a in apps if a.application_status in ("ATTENDED", "NO_SHOW")}
        if not set(given) <= reported:
            raise invalid("results", "unknown_application_id")

    for application_id, attended in given.items():
        a = by_id[application_id]
        a.application_status = "ATTENDED" if attended else "NO_SHOW"
        a.updated_at = now
    if data.mode == "report":
        req.request_status_code = "COMPLETED"
        req.request_status_label = STATUS_LABELS["COMPLETED"]
        req.completed_at = now
    req.updated_at = now
    record_event(db, help_request_id, "COMPLETED" if data.mode == "report" else "CORRECTED",
                 member["member_id"])
    await db.commit()

    return await result_of()
