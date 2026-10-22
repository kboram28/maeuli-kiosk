# ============================================================
# 복지 정보 API — 명세서 v15 MVP-17 (우선순위 B)
#   GET /api/welfare-programs               복지 정보 목록
#   GET /api/welfare-programs/{programId}   복지 정보 내용
# 원문에 적힌 대상 조건과 신청 방법을 그대로 보여준다. 개인 정보와 자동으로 비교하는 맞춤 안내(G5)는 하지 않는다.
# 비회원도 볼 수 있다(유효한 세션은 필요).
# ============================================================
import re
import uuid
from datetime import date, datetime
from typing import Literal

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field
from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_session
from app.core.errors import AppError
from app.core.kiosk import require_member, require_valid_session
from app.models.mvp import Member, WelfareInterest, WelfareProgram

router = APIRouter(tags=["welfare"])


class WelfareItemOut(BaseModel):
    program_id: str
    title: str
    target_summary: str | None
    application_start: date | None
    application_end: date | None


class WelfareListOut(BaseModel):
    items: list[WelfareItemOut]
    next_cursor: str | None


class WelfareDetailOut(BaseModel):
    program_id: str
    title: str
    target_summary: str | None
    how_to_apply: str | None
    contact_org: str | None
    contact_phone: str | None
    contact_place: str | None
    as_of: datetime
    is_virtual: bool
    read_sentences: list[str]


def _sentences(*texts: str | None, limit: int = 30) -> list[str]:
    out: list[str] = []
    for text in texts:
        if text:
            out += [p.strip() for p in re.split(r"(?<=[.!?。])\s+|\n+", text.strip()) if p.strip()]
    return out[:limit]


async def listed_programs(db: AsyncSession) -> list[WelfareProgram]:
    """복지 정보 목록(MVP-17)에 나가는 사업들. 대기 화면의 건수(welfare_program_count)도 이 함수로 센다."""
    return (await db.execute(select(WelfareProgram).order_by(
        WelfareProgram.as_of.desc(), WelfareProgram.program_id))).scalars().all()


@router.get("/welfare-programs", response_model=WelfareListOut,
            summary="MVP-17 복지 정보 목록 (일반 안내)")
async def list_welfare_programs(limit: int = Query(default=4, ge=1, le=20),
                                cursor: str | None = None,
                                session: dict = Depends(require_valid_session),
                                db: AsyncSession = Depends(get_session)):
    rows = await listed_programs(db)
    start = int(cursor) if cursor and cursor.isdigit() else 0
    page = rows[start:start + limit]
    return WelfareListOut(
        items=[WelfareItemOut(program_id=p.program_id, title=p.title,
                              target_summary=p.target_summary,
                              application_start=p.application_start,
                              application_end=p.application_end) for p in page],
        next_cursor=str(start + limit) if start + limit < len(rows) else None)


@router.get("/welfare-programs/{program_id}", response_model=WelfareDetailOut,
            summary="MVP-17 복지 정보 내용")
async def get_welfare_program(program_id: str,
                              session: dict = Depends(require_valid_session),
                              db: AsyncSession = Depends(get_session)):
    p = await db.get(WelfareProgram, program_id)
    if p is None:
        raise AppError("RESOURCE_NOT_FOUND", 404, "복지 정보를 찾을 수 없음", "retry",
                       ["찾는 내용이 없어요."])
    return WelfareDetailOut(
        program_id=p.program_id, title=p.title, target_summary=p.target_summary,
        how_to_apply=p.how_to_apply, contact_org=p.contact_org, contact_phone=p.contact_phone,
        contact_place=p.contact_place, as_of=p.as_of, is_virtual=p.is_virtual,
        read_sentences=[p.title, *_sentences(p.target_summary, p.how_to_apply)])


# ── 관심 등록(북마크) [백엔드 추가] 261013 ──────────────────
# 복지는 신청 상태를 추적하지 않아서(주민이 기관에 직접 신청) 마이페이지에 보여줄
# "신청 현황"이 없다. 대신 "나중에 보기" 용도의 관심 등록만 둔다.
class InterestOut(BaseModel):
    program_id: str
    interested: bool


async def member_interests(db: AsyncSession, member_id: str) -> list[tuple[WelfareInterest, WelfareProgram]]:
    """이 회원이 관심 등록한 복지 정보 (my_page.py 에서도 쓴다)."""
    rows = (await db.execute(
        select(WelfareInterest, WelfareProgram)
        .join(WelfareProgram, WelfareProgram.program_id == WelfareInterest.program_id)
        .where(WelfareInterest.member_id == uuid.UUID(member_id))
        .order_by(WelfareInterest.created_at.desc()))).all()
    return rows


@router.post("/welfare-programs/{program_id}/interest", response_model=InterestOut,
             summary="복지 정보 관심 등록")
async def add_interest(program_id: str, member: dict = Depends(require_member),
                       db: AsyncSession = Depends(get_session)):
    if await db.get(WelfareProgram, program_id) is None:
        raise AppError("RESOURCE_NOT_FOUND", 404, "복지 정보를 찾을 수 없음", "retry",
                       ["찾는 내용이 없어요."])
    # 이미 등록돼 있어도 같은 결과 (두 번 눌러도 안전)
    stmt = pg_insert(WelfareInterest).values(
        member_id=uuid.UUID(member["member_id"]), program_id=program_id)
    await db.execute(stmt.on_conflict_do_nothing(
        index_elements=["member_id", "program_id"]))
    await db.commit()
    return InterestOut(program_id=program_id, interested=True)


@router.delete("/welfare-programs/{program_id}/interest", response_model=InterestOut,
               summary="복지 정보 관심 등록 취소")
async def remove_interest(program_id: str, member: dict = Depends(require_member),
                          db: AsyncSession = Depends(get_session)):
    await db.execute(delete(WelfareInterest).where(
        WelfareInterest.member_id == uuid.UUID(member["member_id"]),
        WelfareInterest.program_id == program_id))
    await db.commit()
    return InterestOut(program_id=program_id, interested=False)


# ── 맞춤 안내(G5) [백엔드 추가] 261022 — 명세서 API-INF-01 ──────────────
# 지금 회원 정보에 실제로 있는 건 나이(birth_date)뿐이다(소득·가구·주거·농업·보호대상은
# 회원 테이블에 아예 없음 — 11종 분류(G5) 입력은 아직 없다). 그래서 비교 규칙(명세 5.5)의
# "모르면 needs_check" 원칙을 그대로 따라, 나이만 직접 비교하고 나머지는 사업이 그 조건을
# 실제로 언급한 경우에만 unknown_conditions로 돌려준다 — 아예 조건이 없는 사업까지 전부
# "확인 필요"로 뒤덮으면 쓸모가 없어서다. 나이가 안 맞는 경우만 목록에서 뺀다(명세: 불일치는 제외).
ASK_SENTENCES = {
    "residency": "사는 곳 조건은 담당자가 확인해요.",
    "household": "가구 조건은 담당자가 확인해요.",
    "income": "소득 조건은 담당자가 확인해요.",
    "housing": "주거 조건은 담당자가 확인해요.",
    "farming": "농사짓는지는 담당자가 확인해요.",
    "special_protection": "그 조건은 담당자가 확인해요.",
    "existing_support_exclusion": "다른 지원을 받고 있는지는 담당자가 확인해요.",
}
WELFARE_MATCHING_DISCLAIMER = "신청 가능 여부는 담당 기관이 확인해요."


class WelfareMatchIn(BaseModel):
    question_text: str | None = None
    topic: str | None = None
    limit: int = Field(default=4, ge=1, le=20)


class WelfareMatchConditionOut(BaseModel):
    condition: str
    member_field: str | None = None


class WelfareMatchUnknownOut(BaseModel):
    condition: str
    ask_sentence: str


class WelfareMatchItemOut(BaseModel):
    program_id: str
    title: str
    match_level: Literal["likely", "needs_check"]
    reason_sentences: list[str]
    matched_conditions: list[WelfareMatchConditionOut]
    unknown_conditions: list[WelfareMatchUnknownOut]
    application_period: dict | None
    contact: dict | None
    doc_ref: str
    as_of: datetime


class WelfareMatchesOut(BaseModel):
    items: list[WelfareMatchItemOut]
    excluded_count: int
    disclaimer_sentence: str


def _member_age(birth_date: date, as_of: date) -> int:
    return as_of.year - birth_date.year - ((as_of.month, as_of.day) < (birth_date.month, birth_date.day))


def _has_stated_condition(value) -> bool:
    """이 사업이 그 항목에 대해 실제로 뭔가 적어 뒀는지(전부 null이면 원문에 조건이 없다는 뜻이 아니라
    데이터팀이 '확정 못함'으로 남긴 자리일 수 있지만, 비교할 단서가 전혀 없으므로 물어볼 것도 없다)."""
    if value is None:
        return False
    if isinstance(value, dict):
        return any(_has_stated_condition(v) for v in value.values())
    if isinstance(value, list):
        return len(value) > 0
    return True


def _evaluate_welfare_match(conditions: dict | None, member_age: int):
    """반환: (match_level, matched_conditions, unknown_conditions) 또는 None(나이 불일치로 제외)."""
    matched: list[dict] = []
    unknown: list[dict] = []
    if conditions:
        age = conditions.get("age")
        if isinstance(age, dict) and (age.get("min") is not None or age.get("max") is not None):
            lo, hi = age.get("min"), age.get("max")
            if (lo is not None and member_age < lo) or (hi is not None and member_age > hi):
                return None
            matched.append({"condition": "age", "member_field": "birth_date"})
        for field, ask_sentence in ASK_SENTENCES.items():
            if _has_stated_condition(conditions.get(field)):
                unknown.append({"condition": field, "ask_sentence": ask_sentence})
    level = "needs_check" if unknown else "likely"
    return level, matched, unknown


def _welfare_application_period(p: WelfareProgram) -> dict | None:
    if p.application_start or p.application_end:
        return {"start": p.application_start, "end": p.application_end}
    if p.application_period_text:
        return {"text": p.application_period_text}
    return None


@router.post("/me/welfare-matches", response_model=WelfareMatchesOut,
             summary="API-INF-01 맞춤 안내 조회 (G5)")
async def welfare_matches(data: WelfareMatchIn = WelfareMatchIn(),
                          member: dict = Depends(require_member),
                          db: AsyncSession = Depends(get_session)):
    m = await db.get(Member, uuid.UUID(member["member_id"]))
    member_age = _member_age(m.birth_date, date.today())

    rows = await listed_programs(db)
    items: list[WelfareMatchItemOut] = []
    excluded_count = 0
    for p in rows:
        result = _evaluate_welfare_match(p.eligibility_conditions, member_age)
        if result is None:
            excluded_count += 1
            continue
        level, matched, unknown = result
        reason_sentences = ["나이가 맞아요."] if any(c["condition"] == "age" for c in matched) else []
        items.append(WelfareMatchItemOut(
            program_id=p.program_id, title=p.title, match_level=level,
            reason_sentences=reason_sentences,
            matched_conditions=[WelfareMatchConditionOut(**c) for c in matched],
            unknown_conditions=[WelfareMatchUnknownOut(**c) for c in unknown],
            application_period=_welfare_application_period(p),
            contact={"org": p.contact_org, "phone": p.contact_phone, "place": p.contact_place},
            doc_ref=p.program_id, as_of=p.as_of))

    # 나이가 실제로 맞아서 걸러진 것(진짜 맞춤)을 가장 먼저 — 그 중에서도 다른 조건까지 다 확인된
    # likely를 needs_check보다 앞에 둔다. 아무 조건도 안 맞혀 본 것(matched_conditions 없음)은
    # 뒤로 — 안 그러면 limit 안에 "조건 없음/확인 필요" 일반 사업만 채워지고 진짜 맞춤 결과가 밀린다.
    def _sort_key(it: WelfareMatchItemOut) -> tuple[int, int]:
        matched_rank = 0 if it.matched_conditions else 1
        level_rank = 0 if it.match_level == "likely" else 1
        return (matched_rank, level_rank)
    items.sort(key=_sort_key)
    return WelfareMatchesOut(items=items[:data.limit], excluded_count=excluded_count,
                             disclaimer_sentence=WELFARE_MATCHING_DISCLAIMER)
