# ============================================================
# 품앗이 현황 · 상세 · 수정/취소 · 이장님 전체 일정 — 명세서 v15
#   GET  /api/help-requests/{id}/status       모집 현황 보기 (숫자만 가볍게)    API-HLP-15
#   GET  /api/me/help-requests/{id}           내 품앗이 상세 (요청자·지원자)    API-HLP-06
#   POST /api/help-requests/{id}/changes      모집 내용 수정·모집 취소 (요청자) API-HLP-11
#   GET  /api/admin/help-requests             마을 모집·지원 현황 (이장님, 조회만) API-HLP-10
# 개인정보: 지원자 이름은 요청자 본인의 상세와 이장님 조회에만 준다(공개 목록에는 넣지 않는다).
# 문자 발송은 아직 없다(mock). 알려야 할 사람 수(notified_count)만 계산해서 돌려주고 이력에 남긴다.
# ============================================================
import json
import uuid
from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.help_rules import (correctable_until, display_names as _display_names, help_deadline_for,
                                 pumasi_time_slot_code, pumasi_time_validation_error)
from app.api.pumasi import (
    APPLICATION_ACTIVE,
    STATUS_LABELS,
    PumasiStatus,
    application_status_out,
    build_help_request_out,
    effective_status,
)
from app.api.pumasi_apply import (
    TIME_SLOT_LABELS,
    _refresh_status,
    record_event,
)
from app.core.admin_auth import require_roles, scope_of
from app.core.db import get_session
from app.core.errors import AppError
from app.core.input_limits import MAX_HEADCOUNT  # [백엔드 추가] 261222 — 보안 점검 4
from app.core.kiosk import optional_session, require_member
from app.core.text_parse import parse_headcount, parse_time_slot, parse_work_date
from app.core.time import now_kst, to_kst_iso
from app.models.mvp import HelpApplication, HelpRequest, HelpRequestEvent, Member

router = APIRouter(tags=["pumasi"])


def _not_a_party() -> AppError:
    return AppError("NOT_A_PARTY", 403, "모집자·지원자가 아님", "none", ["내 품앗이만 볼 수 있어요."])


def _not_found() -> AppError:
    return AppError("RESOURCE_NOT_FOUND", 404, "품앗이 모집을 찾을 수 없음", "retry",
                    ["찾는 내용이 없어요."])


def _underfilled(row: HelpRequest) -> bool:
    """마감(CLOSED)되었는데 모집 인원보다 적게 찬 경우 (인원 부족 마감)."""
    return effective_status(row).code == "CLOSED" and row.applied_count < row.headcount


# ── 모집 현황 보기 (API-HLP-15) ───────────────────────────────
@router.get("/help-requests/{help_request_id}/status", summary="API-HLP-15 모집 현황 보기")
async def help_request_status(help_request_id: str,
                              session: dict | None = Depends(optional_session),
                              db: AsyncSession = Depends(get_session)):
    """인원이 얼마나 찼는지만 가볍게 준다. 키오스크가 짧은 간격으로 다시 불러 화면의 숫자를 갱신한다."""
    row = await db.get(HelpRequest, help_request_id)
    if row is None:
        raise _not_found()
    seconds = max(0, int((row.apply_deadline_at - datetime.now(timezone.utc)).total_seconds()))
    out = {
        "help_request_id": row.help_request_id, "request_version": row.request_version,
        "applied_count": row.applied_count, "headcount": row.headcount,
        "status": effective_status(row).model_dump(),
        "apply_deadline_at": to_kst_iso(row.apply_deadline_at), "seconds_to_deadline": seconds,
        "updated_at": to_kst_iso(row.updated_at) if row.updated_at else None,
    }
    if session and session.get("member_id") and session.get("identity_status") == "verified":
        mine = (await db.execute(
            select(HelpApplication).where(HelpApplication.help_request_id == help_request_id,
                                          HelpApplication.applicant_member_id == session["member_id"])
            .order_by(HelpApplication.applied_at.desc()))).scalars().first()
        if mine is not None:
            out["my_application_status"] = application_status_out(mine.application_status).model_dump()
    return out


# ── 내 품앗이 상세 (API-HLP-06) ────────────────────────────────
@router.get("/me/help-requests/{help_request_id}", summary="API-HLP-06 내 품앗이 상세")
async def my_help_request_detail(help_request_id: str,
                                 member: dict = Depends(require_member),
                                 db: AsyncSession = Depends(get_session)):
    me = member["member_id"]
    row = await db.get(HelpRequest, help_request_id)
    if row is None:
        raise _not_found()
    apps = (await db.execute(
        select(HelpApplication).where(HelpApplication.help_request_id == help_request_id)
        .order_by(HelpApplication.applied_at))).scalars().all()
    is_requester = row.requester_member_id == me
    mine = [a for a in apps if a.applicant_member_id == me]
    if not is_requester and not mine:
        raise _not_a_party()     # 모집자도 지원자도 아니면 볼 수 없다

    request = build_help_request_out(row, can_see_place_detail=True).model_dump(mode="json")
    request["underfilled"] = _underfilled(row)
    request["correctable_until"] = to_kst_iso(await correctable_until(db, help_request_id))
    out: dict = {"request": request}

    if is_requester:
        names = await _display_names(db, [a.applicant_member_id for a in apps])
        out["applicants"] = [
            {"application_id": a.application_id,
             "display_name": names.get(a.applicant_member_id, "이웃"),
             "applied_at": to_kst_iso(a.applied_at),
             "status": application_status_out(a.application_status).model_dump()}
            for a in apps]
    if mine:
        latest = mine[-1]
        out["my_application"] = {"application_id": latest.application_id,
                                 "status": application_status_out(latest.application_status).model_dump(),
                                 "applied_at": to_kst_iso(latest.applied_at)}

    events = (await db.execute(
        select(HelpRequestEvent).where(HelpRequestEvent.help_request_id == help_request_id)
        .order_by(HelpRequestEvent.occurred_at))).scalars().all()
    out["change_history"] = [
        {"occurred_at": to_kst_iso(e.occurred_at), "change_type": e.change_type,
         "changed_by_member_id": e.changed_by_member_id, "reason": e.reason} for e in events]
    return out


# ── 모집 내용 수정·모집 취소 (API-HLP-11) ─────────────────────────
class HelpChanges(BaseModel):
    work_date: str | None = None
    time_slot: str | None = None
    # [백엔드 추가] 261112 — Front 재요청(v4 🟡7): 시작·끝 시간("HH:MM")도 바꿀 수 있게.
    start_time: str | None = None
    end_time: str | None = None
    # [백엔드 추가] 261201 — AI 담당 요청(프롬프트 인젝션 점검 중 발견): 등록 때와 같은 상한(40자)을 수정 때도 건다.
    place: str | None = Field(default=None, max_length=40)
    place_detail: str | None = None
    task: str | None = Field(default=None, max_length=40)
    headcount: int | str | None = None
    equipment: str | None = None
    other_notes: str | None = None


class HelpChangeRequestIn(BaseModel):
    expected_version: int
    changes: HelpChanges | None = None
    cancel_request: bool = False
    reason: str | None = None
    notify: bool = True


def _invalid(field: str, reason: str) -> AppError:
    return AppError("VALIDATION_FAILED", 400, "바꿀 값의 형식이 틀림", "reprompt",
                    ["입력한 내용을 다시 확인해 주세요."],
                    field_errors=[{"field": field, "reason": reason}])


@router.post("/help-requests/{help_request_id}/changes", summary="API-HLP-11 모집 내용 수정·취소")
async def change_help_request(help_request_id: str, body: HelpChangeRequestIn,
                              member: dict = Depends(require_member),
                              db: AsyncSession = Depends(get_session)):
    """요청자가 올린 모집의 날짜·시간대·장소·인원·작업 내용을 바꾸거나 모집을 취소한다."""
    me = member["member_id"]
    req = await db.get(HelpRequest, help_request_id, with_for_update=True)
    if req is None:
        raise _not_found()
    if req.requester_member_id != me:
        raise _not_a_party()
    if req.request_status_code in ("COMPLETED", "CANCELLED"):
        raise AppError("ALREADY_PROCESSED", 409, "완료·취소된 모집", "none", ["이미 끝난 모집이에요."])
    if body.expected_version != req.request_version:
        raise AppError("VERSION_CONFLICT", 409, "그사이 지원·변경됨", "reprompt",
                       ["모집 내용이 바뀌었어요."], latest_version=req.request_version)

    now = datetime.now(timezone.utc)
    confirmed = (await db.execute(
        select(HelpApplication).where(HelpApplication.help_request_id == help_request_id,
                                      HelpApplication.application_status == APPLICATION_ACTIVE)
        .order_by(HelpApplication.applied_at))).scalars().all()

    # ── 모집 취소: 지원도 모두 자동 취소하고 알린다 ──
    if body.cancel_request:
        for a in confirmed:
            a.application_status, a.cancelled_at, a.updated_at = "CANCELLED", now, now
        req.applied_count = 0
        req.request_status_code, req.request_status_label = "CANCELLED", STATUS_LABELS["CANCELLED"]
        req.request_version += 1
        req.updated_at = now
        record_event(db, help_request_id, "CANCELLED", me, body.reason,
                     {"cancelled_application_ids": [a.application_id for a in confirmed]})
        await db.commit()
        return {"request_version": req.request_version, "status": effective_status(req).model_dump(),
                "apply_deadline_at": to_kst_iso(req.apply_deadline_at),
                "auto_cancelled_application_ids": [a.application_id for a in confirmed],
                "notified_count": len(confirmed) if body.notify else 0}

    # ── 내용 수정 ──
    ch = (body.changes.model_dump(exclude_none=True) if body.changes else {})
    if not ch:
        raise _invalid("changes", "nothing_to_change")

    new_date = req.work_date
    if "work_date" in ch:
        parsed = parse_work_date(ch["work_date"], now_kst().date())
        if parsed is None:
            raise _invalid("work_date", "unreadable")
        if parsed <= now_kst().date():
            # [백엔드 수정] 261104 — Front 요청: 화면 안내와 문장 맞춤("내일 이후" → "내일부터")
            raise AppError("INVALID_WORK_DATE", 422, "바꾼 작업일이 오늘·지난 날짜", "reprompt",
                           ["날짜는 내일부터 고를 수 있어요."])  # [AI 수정] 261104
        new_date = parsed
    new_slot = req.time_slot_code
    if "time_slot" in ch:
        new_slot = parse_time_slot(ch["time_slot"])
        if new_slot is None:
            raise _invalid("time_slot", "must_be_morning_afternoon_or_all_day")
    # [백엔드 추가] 261112 — Front 재요청(v4 🟡7): 시작·끝 시간도 바꿀 수 있다. 하나만 보내면
    # 다른 쪽은 지금 저장된 값을 그대로 쓴다. 둘 다 있으면 5번과 같은 검사를 하고 time_slot을 다시 정한다.
    new_start, new_end = req.start_time, req.end_time
    if "start_time" in ch:
        try:
            new_start = datetime.strptime(ch["start_time"], "%H:%M").time()
        except (ValueError, TypeError):
            raise _invalid("start_time", "unreadable")
    if "end_time" in ch:
        try:
            new_end = datetime.strptime(ch["end_time"], "%H:%M").time()
        except (ValueError, TypeError):
            raise _invalid("end_time", "unreadable")
    if "start_time" in ch or "end_time" in ch:
        if not (new_start and new_end):
            raise _invalid("start_time", "both_required")
        reason = pumasi_time_validation_error(new_start, new_end)
        if reason:
            raise _invalid("start_time", reason)
        new_slot = pumasi_time_slot_code(new_start, new_end)
    new_headcount = req.headcount
    if "headcount" in ch:
        new_headcount = parse_headcount(ch["headcount"])
        if new_headcount is None or new_headcount < 1:
            raise _invalid("headcount", "must_be_positive_integer")
        if new_headcount > MAX_HEADCOUNT:  # [백엔드 추가] 261222 — 보안 점검 4
            raise _invalid("headcount", "too_large")
    for field in ("place", "task"):
        if field in ch and not str(ch[field]).strip():
            raise _invalid(field, "empty")

    changed = {}
    if new_date != req.work_date:
        changed["work_date"] = new_date.isoformat()
        req.work_date = new_date
        req.apply_deadline_at = await help_deadline_for(db, new_date)    # 작업일을 바꾸면 마감 시각을 다시 계산
    if new_slot != req.time_slot_code or new_start != req.start_time or new_end != req.end_time:
        changed["time_slot"] = new_slot
        changed["start_time"] = new_start.strftime("%H:%M") if new_start else None
        changed["end_time"] = new_end.strftime("%H:%M") if new_end else None
        req.time_slot_code, req.time_slot_label = new_slot, TIME_SLOT_LABELS[new_slot]
        req.start_time, req.end_time = new_start, new_end
    for field in ("place", "place_detail", "task", "equipment", "other_notes"):
        if field in ch and ch[field] != getattr(req, field):
            changed[field] = ch[field]
            setattr(req, field, ch[field])
    auto_cancelled: list[str] = []
    if new_headcount != req.headcount:
        changed["headcount"] = new_headcount
        req.headcount = new_headcount
        # 인원을 현재 지원 인원보다 줄이면 먼저 지원한 순서대로 남기고 늦게 지원한 사람부터 자동 취소한다
        while len(confirmed) - len(auto_cancelled) > new_headcount:
            victim = confirmed[len(confirmed) - 1 - len(auto_cancelled)]
            victim.application_status, victim.cancelled_at, victim.updated_at = "CANCELLED", now, now
            auto_cancelled.append(victim.application_id)
        req.applied_count = len(confirmed) - len(auto_cancelled)
    if not changed:
        raise _invalid("changes", "nothing_to_change")

    req.request_version += 1
    _refresh_status(req)
    req.updated_at = now
    record_event(db, help_request_id, "CHANGED", me, body.reason, changed)
    if auto_cancelled:
        record_event(db, help_request_id, "HEADCOUNT_REDUCED", me, body.reason,
                     {"cancelled_application_ids": auto_cancelled})
    await db.commit()
    # 이미 지원한 사람에게 바뀐 내용을 문자로 알린다 (문자는 아직 mock 이라 인원 수만 돌려준다)
    return {"request_version": req.request_version, "status": effective_status(req).model_dump(),
            "apply_deadline_at": to_kst_iso(req.apply_deadline_at),
            "auto_cancelled_application_ids": auto_cancelled,
            "notified_count": len(confirmed) if body.notify else 0}


# ── 이장님: 마을 전체 일정 (API-HLP-10) ─────────────────────────
@router.get("/admin/help-requests", summary="API-HLP-10 품앗이 전체 일정 (이장님, 조회 전용)")
async def admin_help_requests(
    date_from: date | None = Query(default=None, alias="from"),
    date_to: date | None = Query(default=None, alias="to"),
    status: str | None = None,
    flag: str | None = Query(default=None, description="underfilled | conflict | feedback"),
    updated_since: datetime | None = None,
    limit: int = Query(default=20, ge=1, le=100),
    cursor: str | None = None,
    # [백엔드 추가] 261103 — Front 요청(FE-F18): 관리자 상세 화면(MA-SC-10)에서 모집 하나만
    # 바로 찾을 때 쓴다. 있으면 다른 필터(from/to/status/flag/updated_since/cursor)는 다 무시한다.
    help_request_id: str | None = Query(default=None, description="있으면 이 모집 하나만 찾는다. 있으면 다른 조건은 무시됨"),
    account=Depends(require_roles("VILLAGE_HEAD")),
    db: AsyncSession = Depends(get_session),
):
    """이장님이 담당 마을의 모집·지원 현황을 날짜별로 본다. 조회만 하며 일정·지원자에는 관여하지 않는다."""
    village_ids = (await scope_of(db, account))["village_ids"]
    all_rows = (await db.execute(
        select(HelpRequest).where(HelpRequest.village_id.in_(village_ids or ["-"]))
        .order_by(HelpRequest.work_date.asc(), HelpRequest.help_request_id.asc()))).scalars().all()

    if help_request_id:
        # 단건 조회: 다른 마을 모집·없는 ID면 404가 아니라 빈 목록으로 돌려준다 (프론트가 "목록에서 다시 골라주세요"로 처리)
        rows = [r for r in all_rows if r.help_request_id == help_request_id]
    else:
        rows = all_rows
        if date_from:
            rows = [r for r in rows if r.work_date >= date_from]
        if date_to:
            rows = [r for r in rows if r.work_date <= date_to]
        if updated_since:
            rows = [r for r in rows if r.updated_at >= updated_since]
        if status:
            rows = [r for r in rows if effective_status(r).code == status]
        if flag == "underfilled":
            rows = [r for r in rows if _underfilled(r)]
        elif flag == "feedback":
            rows = []                       # 이용 후기·건의가 아직 없다

    # [백엔드 수정] 261103 — Front 지적(FE-F18): 겹침 계산을 필터링된 rows 안에서만 하면,
    # 단건 조회처럼 rows가 1건으로 줄었을 때 겹치는 다른 모집이 애초에 후보에 없어 항상 빈 목록이
    # 된다. 겹침은 필터와 상관없이 담당 마을 전체(all_rows) 기준으로 계산해서 목록·상세 값이 같게 한다.
    apps = (await db.execute(
        select(HelpApplication).where(HelpApplication.help_request_id.in_([r.help_request_id for r in all_rows] or ["-"]))
        .order_by(HelpApplication.applied_at))).scalars().all()
    names = await _display_names(db, [a.applicant_member_id for a in apps] +
                                 [r.requester_member_id for r in rows if r.requester_member_id])

    # 같은 사람이 같은 날 겹치는 시간대의 두 모집에 지원한 경우 (지원 API 가 막아서 보통 없다)
    by_person: dict[tuple, list[str]] = {}
    for a in apps:
        if a.application_status != APPLICATION_ACTIVE:
            continue
        r = next((x for x in all_rows if x.help_request_id == a.help_request_id), None)
        if r is None:
            continue
        by_person.setdefault((a.applicant_member_id, r.work_date), []).append(r.help_request_id)
    conflicts: dict[str, set] = {}
    for reqs in by_person.values():
        if len(set(reqs)) > 1:
            for rid in reqs:
                conflicts.setdefault(rid, set()).update(set(reqs) - {rid})
    if flag == "conflict" and not help_request_id:
        rows = [r for r in rows if r.help_request_id in conflicts]

    start = int(cursor) if cursor and cursor.isdigit() else 0
    page = rows[start:start + limit]
    items = []
    for r in page:
        out = build_help_request_out(r, can_see_place_detail=True).model_dump(mode="json")
        out.pop("my_application_status", None)
        out.pop("place_detail", None)   # 이장님 조회에는 세부 위치를 주지 않는다 (명세 HLP-10 필드)
        out.update({
            "requester_display_name": names.get(r.requester_member_id or "", None),
            "underfilled": _underfilled(r),
            "applicants": [{"application_id": a.application_id,
                            "display_name": names.get(a.applicant_member_id, "이웃"),
                            "status": application_status_out(a.application_status).model_dump()}
                           for a in apps if a.help_request_id == r.help_request_id],
            "conflicts": [{"help_request_id": c} for c in sorted(conflicts.get(r.help_request_id, []))],
            "open_feedback_count": 0,
        })
        items.append(out)
    return {"items": items,
            "next_cursor": str(start + limit) if start + limit < len(rows) else None}
