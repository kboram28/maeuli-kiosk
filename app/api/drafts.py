# ============================================================
# 초안 API — 명세서 v15 1.1 초안 → 확인 → 확정 흐름 (음성·대화 경로)
#   PUT /api/sessions/{sessionId}/drafts/help-request     품앗이 모집 초안   API-HLP-01
#   PUT /api/sessions/{sessionId}/drafts/market-request   공동구매 요청 초안 API-MKT-03
#   GET /api/sessions/{sessionId}/drafts/{draftId}/result 저장 결과 확인     API-SES-07
# 모델은 초안을 만들 값(slots)만 넘기고, 백엔드가 검사·확인 문구·저장을 맡는다.
# 확정은 각 도메인의 POST (POST /help-requests, POST /market/requests)에 draft_id + confirmed:true 로 한다.
# 초안은 본인 확인이 끝난 회원 세션에서만 만들 수 있고, 세션이 끝나면 함께 지워진다.
# ============================================================
import uuid
from datetime import date, datetime, time, timedelta

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.market import open_visit_for, product_out, weekday_label
from app.core.app_config import get_config_bool
from app.core.db import get_session
from app.core.help_rules import help_deadline_for, pumasi_time_slot_code, pumasi_time_validation_error
from app.core.drafts import expires_at, load_draft, new_draft_id, save_draft
from app.core.errors import AppError, session_invalid
from app.core.input_limits import MAX_HEADCOUNT, MAX_ITEM_QUANTITY  # [백엔드 추가] 261222 — 보안 점검 4
from app.core.kiosk import require_member
from app.core.text_parse import (
    format_date_korean,
    josa,
    parse_headcount,
    parse_time_slot,
    parse_work_date,
)
from app.core.time import KST, now_kst, to_kst_iso
from app.models.mvp import MarketProduct

router = APIRouter(tags=["drafts"])

# [백엔드 수정] 261112 — Front 재요청(v4 🟡4): EVENING 추가(시작·끝 시간으로 재계산될 때만 나옴)
TIME_SLOT_LABELS = {"MORNING": "오전", "AFTERNOON": "오후", "ALL_DAY": "종일", "EVENING": "저녁"}
TASK_TYPES = {"FARM_WORK", "HARVEST", "CARRY", "HOUSEWORK", "ETC"}

HELP_REQUIRED = ["work_date", "time_slot", "place", "task", "headcount"]
HELP_REPROMPTS = {
    "work_date": "언제 하실 건가요?",
    # [백엔드 수정] 261112 — Front 재요청(v4 🟡8): 시간대 말 대신 시작·끝 시간을 묻는 문장으로.
    "time_slot": "몇 시부터 몇 시까지 하실까요?",
    "place": "어디에서 하나요?",
    "task": "어떤 일을 도와줄 분이 필요하세요?",
    "headcount": "몇 분이 필요하세요?",
}
HELP_LABELS = {"work_date": "날짜", "time_slot": "시간", "place": "장소", "place_detail": "세부 위치",
               "task": "하는 일", "headcount": "모집 인원", "equipment": "필요한 것", "other_notes": "기타"}


def _session_guard(session_id: uuid.UUID, member: dict) -> str:
    """경로의 sessionId 는 지금 세션이어야 한다 (남의 세션 초안을 만들거나 읽지 못하게)."""
    if str(session_id) != member["session_id"]:
        raise session_invalid()
    return member["session_id"]


def _ttl(member: dict) -> int:
    return int(member.get("ttl_sec") or 600)


# ── 품앗이 모집 초안 (API-HLP-01) ─────────────────────────────
class HelpSlots(BaseModel):
    work_date: str | None = None
    work_date_text: str | None = None
    time_slot: str | None = None
    time_slot_text: str | None = None
    # [백엔드 추가] 261112 — Front 재요청(v4): 시작·끝 시간("HH:MM"). AI가 _pumasi_draft()에 실어 보내면 받는다.
    start_time: str | None = None
    end_time: str | None = None
    place: str | None = None
    place_detail: str | None = None
    task: str | None = None
    task_type: str | None = None
    headcount: int | str | None = None
    equipment: str | None = None
    other_notes: str | None = None


class HelpDraftIn(BaseModel):
    draft_id: str | None = None
    slots: HelpSlots = HelpSlots()


def normalize_help(slots: dict, today: date) -> tuple[dict, list[dict], list[str]]:
    """초안 slots -> (정리된 값, 잘못된 값 목록, 빠진 필수 항목). 상대 시간·시간대·인원 표현을 값으로 바꾼다."""
    invalid: list[dict] = []
    norm: dict = {"place_detail": slots.get("place_detail"), "equipment": slots.get("equipment"),
                  "other_notes": slots.get("other_notes")}

    wd_raw = slots.get("work_date") or slots.get("work_date_text")
    work_date = parse_work_date(wd_raw, today) if wd_raw else None
    if wd_raw and work_date is None:
        invalid.append({"field": "work_date", "reason": "unreadable"})
    elif work_date is not None and work_date <= today:
        invalid.append({"field": "work_date", "reason": "must_be_tomorrow_or_later"})
        work_date = None
    norm["work_date"] = work_date

    # [백엔드 추가] 261112 — Front 재요청(v4): 시작·끝 시간("HH:MM"). AI가 말에서 뽑아 보내면 받는다.
    for field in ("start_time", "end_time"):
        raw = slots.get(field)
        parsed = None
        if raw:
            try:
                parsed = datetime.strptime(raw, "%H:%M").time()
            except ValueError:
                invalid.append({"field": field, "reason": "unreadable"})
        norm[field] = parsed

    ts_raw = slots.get("time_slot") or slots.get("time_slot_text")
    time_slot = parse_time_slot(ts_raw) if ts_raw else None
    if ts_raw and time_slot is None:
        invalid.append({"field": "time_slot", "reason": "must_be_morning_afternoon_or_all_day"})
    # 시간대 말(오전/오후/종일)이 없어도 시작·끝 시간이 둘 다 있으면 거기서 시간대를 다시 정한다.
    if time_slot is None and norm["start_time"] and norm["end_time"]:
        reason = pumasi_time_validation_error(norm["start_time"], norm["end_time"])
        if reason:
            invalid.append({"field": "start_time", "reason": reason})
        else:
            time_slot = pumasi_time_slot_code(norm["start_time"], norm["end_time"])
    norm["time_slot"] = time_slot

    hc_raw = slots.get("headcount")
    headcount = parse_headcount(hc_raw) if hc_raw is not None else None
    if hc_raw is not None and (headcount is None or headcount < 1):
        invalid.append({"field": "headcount", "reason": "must_be_positive_integer"})
        headcount = None
    elif headcount is not None and headcount > MAX_HEADCOUNT:  # [백엔드 추가] 261222 — 보안 점검 4
        invalid.append({"field": "headcount", "reason": "too_large"})
        headcount = None
    norm["headcount"] = headcount

    # [백엔드 수정] 261201 — AI 담당 요청(프롬프트 인젝션 점검 중 발견): 음성 경로(draft_id)는
    # 이 함수를 거쳐 저장되는데, 터치 경로(HelpRequestCreateIn)와 달리 길이 제한이 없었다.
    # FE 터치 입력 기준과 같은 40자로 맞춘다.
    place = (slots.get("place") or "").strip() or None
    if place and len(place) > 40:
        invalid.append({"field": "place", "reason": "string_too_long"})
        place = None
    norm["place"] = place
    task = (slots.get("task") or "").strip() or None
    if task and len(task) > 40:
        invalid.append({"field": "task", "reason": "string_too_long"})
        task = None
    norm["task"] = task
    task_type = slots.get("task_type")
    if task_type and task_type not in TASK_TYPES:
        invalid.append({"field": "task_type", "reason": "unknown_task_type"})
        task_type = None
    norm["task_type"] = task_type or "ETC"

    missing = [f for f in HELP_REQUIRED if norm.get(f) in (None, "")]
    return norm, invalid, missing


def _help_confirm(norm: dict) -> dict:
    wd: date = norm["work_date"]
    slot = TIME_SLOT_LABELS[norm["time_slot"]]
    sentences = [f"{wd.month}월 {wd.day}일 {weekday_label(wd)} {slot},", f"{norm['place']}에서",
                 f"{norm['task']}에", f"{norm['headcount']}분을 모집합니다.", "이대로 올릴까요?"]
    items = [{"field": "work_date", "label": HELP_LABELS["work_date"], "display": format_date_korean(wd)},
             {"field": "time_slot", "label": HELP_LABELS["time_slot"], "display": slot},
             {"field": "place", "label": HELP_LABELS["place"], "display": norm["place"]},
             {"field": "task", "label": HELP_LABELS["task"], "display": norm["task"]},
             {"field": "headcount", "label": HELP_LABELS["headcount"], "display": f"{norm['headcount']}명"}]
    for field in ("place_detail", "equipment", "other_notes"):
        if norm.get(field):
            items.append({"field": field, "label": HELP_LABELS[field], "display": norm[field]})
    return {"sentences": sentences, "items": items}


@router.put("/sessions/{session_id}/drafts/help-request",
            summary="API-HLP-01 품앗이 모집 초안 작성")
async def put_help_draft(session_id: uuid.UUID, body: HelpDraftIn,
                         member: dict = Depends(require_member),
                         db: AsyncSession = Depends(get_session)):
    sid = _session_guard(session_id, member)
    draft = None
    if body.draft_id:
        draft = await load_draft(sid, body.draft_id)
        if draft is None or draft["type"] != "help_request":
            raise AppError("RESOURCE_NOT_FOUND", 404, "만료되었거나 이 세션의 초안이 아님", "retry",
                           ["처음부터 다시 말씀해 주세요."])
        if draft["status"] == "submitted":
            raise AppError("ALREADY_PROCESSED", 409, "이미 저장한 초안", "none",
                           ["이미 올린 모집이에요."])
    else:
        draft = {"draft_id": new_draft_id(), "type": "help_request", "version": 0,
                 "status": "not_submitted", "slots": {}, "result": None}

    # 이번에 받은 값만 덮어쓴다 (같은 draft_id 로 여러 번 불러 빈 항목을 채운다)
    for key, value in body.slots.model_dump().items():
        if value is not None:
            draft["slots"][key] = value
    draft["version"] += 1

    norm, invalid, missing = normalize_help(draft["slots"], now_kst().date())
    complete = not missing and not invalid
    ttl = _ttl(member)
    await save_draft(sid, draft, ttl)

    first = (invalid[0]["field"] if invalid else (missing[0] if missing else None))
    return {
        "draft_id": draft["draft_id"], "draft_version": draft["version"],
        "complete": complete, "missing_fields": missing, "invalid_fields": invalid,
        "reprompt": ({"sentences": [HELP_REPROMPTS[first]]} if first else None),
        "confirm": _help_confirm(norm) if complete else None,
        "normalized": {**norm, "work_date": norm["work_date"].isoformat() if norm["work_date"] else None},
        "apply_deadline_at": (to_kst_iso(await help_deadline_for(db, norm["work_date"]))
                              if norm["work_date"] else None),
        "expires_at": to_kst_iso(expires_at(ttl)),
    }


# ── 공동구매 요청 초안 (API-MKT-03) ────────────────────────────
class DraftItemIn(BaseModel):
    product_id: str | None = None
    spoken_name: str | None = None
    capacity_text: str | None = None
    quantity: int
    package_unit: str | None = None
    choose_option: str | int | None = None     # 후보가 여럿일 때 고른 것 (product_id 또는 1부터 시작하는 번호)
    accept_free_text: bool | None = None        # 목록에 없는 물건으로 요청하겠다고 확인함


class MarketDraftIn(BaseModel):
    draft_id: str | None = None
    visit_id: str | None = None
    items: list[DraftItemIn] = []
    memo: str | None = None


async def match_market_items(db: AsyncSession, items: list[dict]) -> list[dict]:
    """말한 물건을 상품 목록과 맞춰 본다. matched · ambiguous(후보 여럿) · free_text(목록에 없어도 요청)
    · unconfirmed_free_text(목록에 없는데 아직 확인 안 함)."""
    products = (await db.execute(
        select(MarketProduct).where(MarketProduct.is_active.is_(True))
        .order_by(MarketProduct.product_id))).scalars().all()
    free_text_on = await get_config_bool(db, "market.free_text_on")
    lines = []
    for no, item in enumerate(items, start=1):
        base = {"line_no": no, "quantity": item["quantity"], "package_unit": item.get("package_unit"),
                "options": None, "product": None, "requested_name": None}
        spoken = (item.get("spoken_name") or "").strip()
        if item.get("product_id"):
            p = next((x for x in products if x.product_id == item["product_id"]), None)
            if p is not None:
                lines.append({**base, "match": "matched", "product": product_out(p).model_dump(mode="json")})
                continue
            spoken = spoken or item["product_id"]
        candidates = [p for p in products if spoken and (spoken in p.product_name or p.product_name in spoken)]
        capacity = (item.get("capacity_text") or "").strip()
        if capacity and len(candidates) > 1:
            narrowed = [p for p in candidates if capacity in (p.spec_capacity or "") + (p.spec_count or "")]
            candidates = narrowed or candidates
        choice = item.get("choose_option")
        if choice is not None and len(candidates) > 1:
            picked = None
            if isinstance(choice, int) or str(choice).isdigit():
                idx = int(choice) - 1
                picked = candidates[idx] if 0 <= idx < len(candidates) else None
            else:
                picked = next((p for p in candidates if p.product_id == str(choice)), None)
            candidates = [picked] if picked else candidates
        if len(candidates) == 1:
            lines.append({**base, "match": "matched", "product": product_out(candidates[0]).model_dump(mode="json")})
        elif len(candidates) > 1:
            lines.append({**base, "match": "ambiguous", "requested_name": spoken,
                          "options": [product_out(p).model_dump(mode="json") for p in candidates]})
        else:
            # [백엔드 수정] 261027 — market.free_text_on이 꺼져 있으면 accept_free_text를
            # 보내도 free_text로 확정되지 않는다(목록에 없는 물건 요청 자체를 막음, PM 결정).
            match = ("free_text" if free_text_on and item.get("accept_free_text")
                     else "unconfirmed_free_text")
            lines.append({**base, "match": match, "requested_name": spoken})
    return lines


def _market_reprompt(lines: list[dict], free_text_on: bool) -> str | None:
    for line in lines:
        if line["match"] == "ambiguous":
            names = " ".join(f"{i}번 {o['product_name']}," for i, o in enumerate(line["options"], 1))
            return f"{josa(line['requested_name'], '은', '는')} {names} 어느 것으로 할까요?"
        if line["match"] == "unconfirmed_free_text":
            if not free_text_on:
                # [백엔드 수정] 261027 — market.free_text_on이 꺼져 있을 때는 "그대로 요청할까요?"
                # 처럼 확정할 수 있는 것처럼 안내하지 않는다(실제로는 끝내 확정되지 않음).
                return f"{josa(line['requested_name'], '은', '는')} 목록에 없어요. 목록에 있는 물건으로 다시 말씀해 주세요."
            return f"{josa(line['requested_name'], '은', '는')} 목록에 없어요. 그대로 요청할까요?"
    return None


def _line_name(line: dict) -> str:
    return line["product"]["product_name"] if line["match"] == "matched" else line["requested_name"]


@router.put("/sessions/{session_id}/drafts/market-request",
            summary="API-MKT-03 공동구매 요청 초안 작성")
async def put_market_draft(session_id: uuid.UUID, body: MarketDraftIn,
                           member: dict = Depends(require_member),
                           db: AsyncSession = Depends(get_session)):
    sid = _session_guard(session_id, member)
    if any(i.quantity < 1 for i in body.items):
        raise AppError("VALIDATION_FAILED", 400, "수량은 1 이상 정수여야 함", "reprompt",
                       ["수량은 1개 이상이어야 해요."],
                       field_errors=[{"field": "items.quantity", "reason": "invalid"}])
    if any(i.quantity > MAX_ITEM_QUANTITY for i in body.items):  # [백엔드 추가] 261222 — 보안 점검 4
        raise AppError("VALIDATION_FAILED", 400, f"수량은 {MAX_ITEM_QUANTITY} 이하여야 함", "reprompt",
                       [f"한 품목은 {MAX_ITEM_QUANTITY}개까지 주문할 수 있어요."],
                       field_errors=[{"field": "items.quantity", "reason": "too_large"}])

    draft = None
    if body.draft_id:
        draft = await load_draft(sid, body.draft_id)
        if draft is None or draft["type"] != "market_request":
            raise AppError("RESOURCE_NOT_FOUND", 404, "만료되었거나 이 세션의 초안이 아님", "retry",
                           ["처음부터 다시 말씀해 주세요."])
        if draft["status"] == "submitted":
            raise AppError("ALREADY_PROCESSED", 409, "이미 저장한 초안", "none", ["이미 요청했어요."])
    else:
        draft = {"draft_id": new_draft_id(), "type": "market_request", "version": 0,
                 "status": "not_submitted", "result": None, "visit_id": None, "items": [], "memo": None}

    # 요청을 받는 방문 일정(없으면 가장 가까운 OPEN 방문). 없거나 마감이면 VISIT_NOT_OPEN / ORDER_DEADLINE_PASSED
    visit = await open_visit_for(db, body.visit_id or draft.get("visit_id"), member["village_id"])
    draft["visit_id"] = visit.visit_id
    # 같은 draft_id 로 다시 부를 때는 지금까지의 전체 품목을 보낸다 (수정한 결과가 그대로 초안이 된다)
    if body.items:
        draft["items"] = [i.model_dump() for i in body.items]
    if body.memo is not None:
        draft["memo"] = body.memo
    draft["version"] += 1

    free_text_on = await get_config_bool(db, "market.free_text_on")
    lines = await match_market_items(db, draft["items"])
    complete = bool(lines) and all(l["match"] in ("matched", "free_text") for l in lines)
    missing = [] if lines else ["items"]
    reprompt = _market_reprompt(lines, free_text_on) or ("어떤 물건이 필요하세요?" if not lines else None)
    ttl = _ttl(member)
    await save_draft(sid, draft, ttl)

    confirm = None
    if complete:
        names = ", ".join(f"{_line_name(l)} {l['quantity']}개" for l in lines)
        confirm = {"sentences": [f"{weekday_label(visit.visit_date)} 트럭에", f"{names} 요청할까요?"],
                   "items": [{"field": "item", "label": "물건",
                              "display": f"{_line_name(l)} {l['quantity']}개"} for l in lines]}
    return {
        "draft_id": draft["draft_id"], "draft_version": draft["version"],
        "complete": complete, "missing_fields": missing,
        "reprompt": {"sentences": [reprompt]} if reprompt else None,
        "confirm": confirm,
        "visit": {"visit_id": visit.visit_id, "visit_date": visit.visit_date.isoformat(),
                  "order_deadline_at": to_kst_iso(visit.order_deadline_at)},
        "items": lines, "memo": draft.get("memo"),
        "expires_at": to_kst_iso(expires_at(ttl)),
    }


# ── 저장 결과 확인 (API-SES-07) ────────────────────────────────
@router.get("/sessions/{session_id}/drafts/{draft_id}/result",
            summary="API-SES-07 초안 저장 결과 확인")
async def draft_result(session_id: uuid.UUID, draft_id: str,
                       member: dict = Depends(require_member)):
    if str(session_id) != member["session_id"]:
        raise AppError("OWNER_MISMATCH", 403, "다른 세션의 초안", "none", ["내 기록만 확인할 수 있어요."])
    draft = await load_draft(member["session_id"], draft_id)
    if draft is None:
        raise AppError("RESOURCE_NOT_FOUND", 404, "초안을 찾을 수 없음", "retry", ["찾는 내용이 없어요."])
    return {"draft_id": draft_id, "status": draft["status"], "result": draft.get("result"),
            "expires_at": to_kst_iso(expires_at(_ttl(member)))}
