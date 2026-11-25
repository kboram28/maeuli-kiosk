# ============================================================
# 복지 정보 API — 명세서 v15 MVP-17 (우선순위 B)
#   GET /api/welfare-programs               복지 정보 목록
#   GET /api/welfare-programs/{programId}   복지 정보 내용
# 원문에 적힌 대상 조건과 신청 방법을 그대로 보여준다. 개인 정보와 자동으로 비교하는 맞춤 안내(G5)는 하지 않는다.
# 비회원도 볼 수 있다(유효한 세션은 필요).
# ============================================================
import re
import uuid
from datetime import date, datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field
from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import write_audit
from app.core.db import get_session
from app.core.errors import AppError
from app.core.kiosk import require_member, require_valid_session
from app.core.search import (
    SEMANTIC_MAX_DISTANCE,
    SEMANTIC_TOP_K,
    embed_sq,
    matched_terms_count,
    q_match_clause,
    search_terms,
)
from app.models.mvp import Consent, Member, MemberCategoryValue, WelfareInterest, WelfareProgram

router = APIRouter(tags=["welfare"])


class WelfareItemOut(BaseModel):
    program_id: str
    title: str
    target_summary: str | None
    application_start: date | None
    application_end: date | None
    # [백엔드 추가] 261125 — AI 요청(하이브리드 검색 1단계, 선택 항목): notice.py의 matched_terms와 같다.
    matched_terms: int = 0


class WelfareListOut(BaseModel):
    items: list[WelfareItemOut]
    next_cursor: str | None


class WelfareSearchItem(WelfareItemOut):  # [백엔드 추가] 261125 — AI 요청(하이브리드 검색 3단계)
    match: Literal["KEYWORD", "SEMANTIC"]


class WelfareSearchIn(BaseModel):  # 기존 GET /welfare-programs의 조건 + sq
    q: list[str] | None = None
    limit: int = 4
    cursor: str | None = None
    sq: str | None = None  # 사용자가 말한 문장 그대로 — 로그에 안 남게 POST 본문으로만 받는다


class WelfareSearchOut(BaseModel):
    items: list[WelfareSearchItem]
    next_cursor: str | None


class WelfareDetailOut(BaseModel):
    program_id: str
    title: str
    target_summary: str | None
    how_to_apply: str | None
    # [백엔드 추가] 261111 — Front 지적: 목록 응답에만 있고 상세 응답엔 없었음(화면의 "언제" 줄이 비어 보임).
    # 시작·종료일로 못 나눈 원문(예: "상시신청")은 application_period_text로 따로 둔다(목록과 같은 기준).
    application_start: date | None
    application_end: date | None
    application_period_text: str | None
    # [백엔드 추가] 261111 — Front 지적: DB(welfare_program.required_documents)엔 있는데 응답에 빠져 있었음.
    required_documents: str | None
    contact_org: str | None
    contact_phone: str | None
    contact_place: str | None
    as_of: datetime
    is_virtual: bool
    read_sentences: list[str]


# ── 읽어 주기용 문장 다듬기 [AI 추가] 261119 ──────────────────
# FE 요청 261112 「W-02 읽어 주기 — 온라인 신청은 사이트 이름만」(PM 11/12 확정)
# 원문(target_summary·how_to_apply)을 줄마다 그대로 읽으면 「○」·「-」 머리표, 「주민센터 :」 머리말, 긴 주소를 소리로 읽었다.
# 화면 규칙(FE frontend/src/kiosk/welfare/applyText.js)과 같은 기준으로 머리표·머리말을 떼고,
#   온라인 -> 「온라인으로는 정부24에서 신청할 수 있어요.」 (주소·괄호는 읽지 않음, 모르는 사이트는 이름을 지어내지 않음)
#   방문   -> 「방문 신청은 …에서 할 수 있어요.」 (원문 끝이 「…(에) 방문 신청」인 한 줄일 때만. 아니면 머리말만 떼고 원문대로)
# 화면 표시는 원문 필드(target_summary·how_to_apply)를 FE 가 다듬으므로 여기서는 read_sentences 만 바꾼다.
_KNOWN_SITES = {"gov.kr": "정부24", "bokjiro.go.kr": "복지로"}  # 확인된 이름만 (FE KNOWN_SITES 와 같음)
_SITE_NAMES = tuple(_KNOWN_SITES.values())
_URL_RE = re.compile(r"(?:https?://|(?=www\.))([A-Za-z0-9.-]+\.[A-Za-z]{2,})[^\s)]*")
_BULLET_RE = re.compile(r"^[\s○●◦❍•·\-*]+")
_HEAD_WORDS_RE = re.compile(r"^(주민센터|행정복지센터|읍면사무소|보건소|기타|신청\s*방법|접수\s*방법)\s*[:：]\s*")
_TARGET_HEAD_RE = re.compile(r"^지원\s*대상\s*[:：]\s*")
_ONLINE_RE = re.compile(r"^(?:온라인|인터넷)\s*신청$")
_VISIT_RE = re.compile(r"^방문\s*신청$")
_INLINE_KIND_RE = re.compile(r"^((?:온라인|인터넷|방문)\s*신청)\s*[:：\-]\s*(.+)$")
_VISIT_TAIL_RE = re.compile(r"^(?P<place>.+?)(?:에|으로|로)?\s*방문\s*신청$")  # "거주지 관할 읍면동 주민센터에 방문 신청"
_VISIT_KIND_TAIL_RE = re.compile(r"^(?P<place>.+?)(?:(?:에|으로|로)?\s*(?:방문\s*)?신청|\s*방문)?$")  # 「방문 신청」 항목 안: "…읍·면사무소에 신청" · "…보건소 방문" · 장소만
# 장소 이름으로 끝날 때만 문장으로 바꾼다 ("주소지 읍면사무소 문의 및 방문 신청", "…행정복지센터 제출" 은 원문대로)
_PLACE_END_RE = re.compile(r"(센터|사무소|복지관|보건소|보건지소|농협|축협|조합|군청|교육지원청|과|팀)(\([^)]*\))?(\s*등)?$")

def _split_run_on(text: str) -> str:  # 한 줄에 몰려 온 원문을 줄 중간 「○」·두 칸 뒤 「- 」·「2)」 앞에서 나눈다 (FE splitRunOn)
    text = re.sub(r"[^\S\n]+(?=○)", "\n", text)
    text = re.sub(r"[^\S\n]{2,}(?=-\s)", "\n", text)
    return re.sub(r"[^\S\n]+(?=\d\)\s)", "\n", text)

def _clean_lines(text: str | None) -> list[str]:  # 줄로 나누고 머리표를 뗀 줄들 (빈 줄 제외)
    if not text or text == "not_stated":
        return []
    lines = (_BULLET_RE.sub("", line).strip() for line in _split_run_on(text.replace("\r", "")).split("\n"))
    return [line for line in lines if line]

def _drop_head(line: str) -> str:  # 「주민센터 :」·「기타 :」 같은 분류 머리말, 뒷말에 다시 나오는 앞말(「주민센터 : …주민센터에…」)을 뗀다 (FE dropRepeatedHead)
    if _HEAD_WORDS_RE.match(line):
        return _HEAD_WORDS_RE.sub("", line).strip()
    m = re.match(r"^([^:：]{1,10})\s*[:：]\s*(.+)$", line)
    if m and m.group(1).strip() in m.group(2):
        return m.group(2).strip()
    return line

def _site_name(text: str) -> str | None:  # 글 안의 확인된 사이트 이름 (주소 또는 「정부24」 같은 이름). 모르면 None
    for m in _URL_RE.finditer(text):
        host = m.group(1).lower().removeprefix("www.")
        if host in _KNOWN_SITES:
            return _KNOWN_SITES[host]
    return next((name for name in _SITE_NAMES if name in text), None)

def _without_urls(text: str) -> str:  # 주소는 소리로 읽지 않는다
    return re.sub(r"\s{2,}", " ", _URL_RE.sub("", text)).strip(" -,")

def _visit_sentence(body: str, in_visit_item: bool = False) -> str | None:  # "거주지 관할 읍면동 주민센터에 방문 신청" -> "방문 신청은 거주지 관할 읍면동 주민센터에서 할 수 있어요."
    # 「방문 신청」 머리줄 아래면 "…에 신청"·"…방문"·장소만 있어도 방문 신청이다. 종류 없는 줄은 「…방문 신청」으로 끝날 때만
    m = (_VISIT_KIND_TAIL_RE if in_visit_item else _VISIT_TAIL_RE).match(body)
    if not m:
        return None
    place = m.group("place").strip()
    if not _PLACE_END_RE.search(place) or re.search(r"\d", place):  # 장소 이름이 아니거나 번호·시간이 있으면 그대로
        return None
    return f"방문 신청은 {place}에서 할 수 있어요."

def _spoken_target(text: str | None) -> list[str]:  # 「○ 지원대상 :」 머리말을 뗀 대상 내용 (FE targetText)
    return [_TARGET_HEAD_RE.sub("", line) for line in _clean_lines(text)]

def _spoken_how_to_apply(text: str | None) -> list[str]:  # 신청 방법 원문 -> 읽어 줄 문장들
    items: list[tuple[str | None, list[str]]] = []  # (종류 "online"·"visit"·None, 내용 줄들) — FE applyMethodText 와 같은 묶음
    for line in _clean_lines(text):
        if _ONLINE_RE.match(line):
            items.append(("online", []))
        elif _VISIT_RE.match(line):
            items.append(("visit", []))
        elif m := _INLINE_KIND_RE.match(line):  # "온라인 신청 : 정부24", "방문 신청 - 전남 엽연초생산조합"
            kind = "visit" if m.group(1).startswith("방문") else "online"
            items.append((kind, [m.group(2).strip()]))
        elif items and items[-1][0]:
            items[-1][1].append(line)  # 머리줄 아래 내용 줄 -> 그 항목에
        else:
            items.append((None, [line]))  # 종류 없는 줄은 그 줄 하나가 한 항목

    out: list[str] = []
    for kind, parts in items:
        parts = [_drop_head(p) for p in parts]
        if kind == "online":
            site = next((s for p in parts if (s := _site_name(p))), None)
            out.append(f"온라인으로는 {site}에서 신청할 수 있어요." if site else "온라인으로도 신청할 수 있어요.")
            # 주소·사이트 이름만 있던 줄은 위 문장으로 읽었다. 다른 안내가 남은 줄만 더 읽는다 (괄호는 읽지 않음)
            rest = (re.sub(r"\([^)]*\)", "", _without_urls(p)).strip() for p in parts)
            out += [r for r in rest if r and r not in _SITE_NAMES]
        elif kind == "visit":
            parts = [r for p in parts if (r := _without_urls(p))]
            if not parts:
                out.append("방문해서 신청할 수도 있어요." if out else "방문해서 신청할 수 있어요.")
            elif sentence := _visit_sentence(parts[0], in_visit_item=True):
                out += [sentence, *parts[1:]]  # 아래 줄("평일 09:00~18:00에 방문 신청")은 원문대로
            else:
                out += [f"방문 신청, {parts[0]}", *parts[1:]]  # 문장으로 못 바꾸면 머리말만 떼고 원문대로
        else:
            line = _without_urls(parts[0])
            if line:
                out.append(_visit_sentence(line) or line)
    return out

def _read_sentences(title: str, target_summary: str | None, how_to_apply: str | None, limit: int = 30) -> list[str]:  # [AI 추가] 261119
    return [title, *_spoken_target(target_summary), *_spoken_how_to_apply(how_to_apply)][:limit]

async def listed_programs(db: AsyncSession, q: list[str] | None = None) -> list[WelfareProgram]:
    """복지 정보 목록(MVP-17)에 나가는 사업들. 대기 화면의 건수(welfare_program_count)·맞춤 안내(G5)도
    이 함수로 센다(그 둘은 q 없이 그대로 호출 — 기존과 동일하게 동작).
    [백엔드 수정] 261023 — 신청 기간이 이미 끝난 사업은 안 보여준다(팀 결정). application_end가
    없으면(원문에 마감일이 안 적혀 있던 경우) 끝났다고 단정하지 않고 그대로 보여준다.
    [백엔드 수정] 261116 — AI 요청(261115): q(검색어, 여러 번 가능) 추가. title·target_summary에서
    하나라도 맞으면 포함한다.
    [백엔드 수정] 261125 — AI 요청(하이브리드 검색 1단계): q 필터를 Python에서 SQL(pg_trgm ILIKE)로
    옮긴다(app/core/search.py 공통 함수, notice.py와 같은 조건).
    [백엔드 추가] 261125 — AI 요청(선택 항목): q 검색어가 많이 맞을수록 앞에 오게 다시 세운다."""
    terms = search_terms(q)
    stmt = select(WelfareProgram).where(WelfareProgram.status != "ARCHIVED")
    match_clause = q_match_clause(terms, WelfareProgram.title, WelfareProgram.target_summary)
    if match_clause is not None:
        stmt = stmt.where(match_clause)
    stmt = stmt.order_by(WelfareProgram.as_of.desc(), WelfareProgram.program_id)
    rows = (await db.execute(stmt)).scalars().all()
    today = date.today()
    rows = [p for p in rows if p.application_end is None or p.application_end >= today]
    if terms:
        rows = sorted(rows, key=lambda p: -matched_terms_count(terms, p.title, p.target_summary))
    return rows


def _welfare_fields(p: WelfareProgram, matched_terms: int = 0) -> dict:
    """WelfareItemOut(목록)의 공통 필드. [백엔드 추가] 261125 — GET /welfare-programs와
    POST /welfare-programs/search가 같은 항목 모양을 쓰게 한다(검색은 match 필드만 더 붙인다)."""
    return dict(program_id=p.program_id, title=p.title, target_summary=p.target_summary,
                application_start=p.application_start, application_end=p.application_end,
                matched_terms=matched_terms)


@router.get("/welfare-programs", response_model=WelfareListOut, summary="MVP-17 복지 정보 목록 (일반 안내)")
async def list_welfare_programs(q: list[str] | None = Query(default=None, description="[백엔드 추가] 261116 — 검색어(여러 번 가능: ?q=노인&q=교육), 제목·대상 요약에서 하나라도 맞으면 포함"),
                                limit: int = Query(default=4, ge=1, le=20),
                                cursor: str | None = None,
                                session: dict = Depends(require_valid_session),
                                db: AsyncSession = Depends(get_session)):
    terms = search_terms(q)
    rows = await listed_programs(db, q)
    start = int(cursor) if cursor and cursor.isdigit() else 0
    page = rows[start:start + limit]
    return WelfareListOut(
        items=[WelfareItemOut(**_welfare_fields(p, matched_terms_count(terms, p.title, p.target_summary)))
               for p in page],
        next_cursor=str(start + limit) if start + limit < len(rows) else None)


# ── 복지 하이브리드 검색 (AI 요청 261125, 3단계) ──────────────────
async def _semantic_welfare_programs(db: AsyncSession, sq: str | None,
                                      exclude_program_ids: set[str]) -> list[WelfareProgram]:
    """뜻 검색(의미 검색) — notice.py의 _semantic_notices와 같은 규칙. 복지는 마을로 나뉘지
    않아서(전체 안내) village 조건이 없다 — 게시 중(ARCHIVED 아님)·신청기간 안 지남만 같은 조건."""
    vector = await embed_sq(sq)
    if vector is None:
        return []
    distance = WelfareProgram.embedding.cosine_distance(vector)
    stmt = select(WelfareProgram, distance.label("distance")).where(
        WelfareProgram.status != "ARCHIVED", WelfareProgram.embedding.isnot(None))
    if exclude_program_ids:
        stmt = stmt.where(WelfareProgram.program_id.notin_(exclude_program_ids))
    stmt = stmt.order_by(distance).limit(SEMANTIC_TOP_K)
    rows = (await db.execute(stmt)).all()
    today = date.today()
    return [p for p, dist in rows if dist is not None and dist <= SEMANTIC_MAX_DISTANCE
            and (p.application_end is None or p.application_end >= today)]


@router.post("/welfare-programs/search", response_model=WelfareSearchOut,
             summary="AI 요청(하이브리드 검색 3단계) 글자+뜻 검색")
async def search_welfare_programs(
    data: WelfareSearchIn,
    session: dict = Depends(require_valid_session),
    db: AsyncSession = Depends(get_session),
):
    terms = search_terms(data.q)
    keyword_rows = await listed_programs(db, data.q)
    keyword_ids = {p.program_id for p in keyword_rows}
    # sq가 있을 때만 뜻 검색. 글자검색 결과를 먼저, 뜻 검색 결과를 뒤에 붙인다(점수를 안 섞음).
    semantic_rows = await _semantic_welfare_programs(db, data.sq, keyword_ids)

    rows = [(p, "KEYWORD") for p in keyword_rows] + [(p, "SEMANTIC") for p in semantic_rows]
    start = int(data.cursor) if data.cursor and data.cursor.isdigit() else 0
    page = rows[start:start + data.limit]
    items = [WelfareSearchItem(
        **_welfare_fields(p, matched_terms_count(terms, p.title, p.target_summary) if match == "KEYWORD" else 0),
        match=match) for p, match in page]
    return WelfareSearchOut(
        items=items, next_cursor=str(start + data.limit) if start + data.limit < len(rows) else None)


@router.get("/welfare-programs/{program_id}", response_model=WelfareDetailOut, summary="MVP-17 복지 정보 내용")
async def get_welfare_program(program_id: str,
                              session: dict = Depends(require_valid_session),
                              db: AsyncSession = Depends(get_session)):
    p = await db.get(WelfareProgram, program_id)
    if p is None or p.status == "ARCHIVED":
        raise AppError("RESOURCE_NOT_FOUND", 404, "복지 정보를 찾을 수 없음", "retry",
                       ["찾는 내용이 없어요."])
    return WelfareDetailOut(
        program_id=p.program_id, title=p.title, target_summary=p.target_summary,
        how_to_apply=p.how_to_apply,
        application_start=p.application_start, application_end=p.application_end,
        application_period_text=p.application_period_text,
        required_documents=p.required_documents,
        contact_org=p.contact_org, contact_phone=p.contact_phone,
        contact_place=p.contact_place, as_of=p.as_of, is_virtual=p.is_virtual,
        read_sentences=_read_sentences(p.title, p.target_summary, p.how_to_apply))  # [AI 수정] 261119 머리표·머리말·주소를 다듬어 읽기 (FE 261112 요청)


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


@router.post("/welfare-programs/{program_id}/interest", response_model=InterestOut, summary="복지 정보 관심 등록")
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


@router.delete("/welfare-programs/{program_id}/interest", response_model=InterestOut, summary="복지 정보 관심 등록 취소")
async def remove_interest(program_id: str, member: dict = Depends(require_member),
                          db: AsyncSession = Depends(get_session)):
    await db.execute(delete(WelfareInterest).where(
        WelfareInterest.member_id == uuid.UUID(member["member_id"]),
        WelfareInterest.program_id == program_id))
    await db.commit()
    return InterestOut(program_id=program_id, interested=False)


# ── 맞춤 안내(G5) [백엔드 추가] 261022 — 명세서 API-INF-01 ──────────────
# 나이(birth_date)는 항상 직접 비교한다. 나머지(거주·가구·소득·주거·농업·보호대상·타지원제외)는
# 미리 받는 입력 화면이 따로 있는 게 아니라(팀 결정 261022), 맞춤 안내를 보다가 모르는 조건이
# 생기면(unknown_conditions의 ask_sentence) 주민이 그때 답한 걸 member_category_value에
# 하나씩 채워 넣는다(PUT /me/category-values — [백엔드 수정] 261028 FE 지적: POST로 잘못 적혀 있었음).
# 지금은 그 중 가구(1인 가구 여부)·농업(농업인
# 여부) 두 가지만 실제로 비교하고, 나머지는 아직 비교 로직이 없어 사업이 조건을 언급한 경우
# 여전히 "확인 필요"로만 돌려준다(명세 5.5 "모르면 needs_check" 원칙).
ASK_SENTENCES = {
    "residency": "사는 곳 조건은 담당자가 확인해요.",
    "household": "혼자 사세요?",
    "income": "소득 조건은 담당자가 확인해요.",
    "housing": "주거 조건은 담당자가 확인해요.",
    "farming": "농사를 지으세요?",
    "special_protection": "그 조건은 담당자가 확인해요.",
    "existing_support_exclusion": "다른 지원을 받고 있는지는 담당자가 확인해요.",
}
# household·farming 은 비교 로직이 있어서 member_category_value 에 이 분류·항목으로 저장한다.
CATEGORY_VALUE_FIELDS = {"household": "lives_alone", "farming": "is_farmer"}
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
    ask_sentence: str | None = None  # None = DECLINED(답변 거부) — 다시 묻지 않음(명세 3.7)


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

def _household_wants_one_person(conditions: dict) -> bool:
    household = conditions.get("household")
    if not isinstance(household, dict):
        return False
    return household.get("type") in ("lives_alone", "one_person_household") or household.get("size_max") == 1

def _farming_requires_farmer(conditions: dict) -> bool:
    farming = conditions.get("farming")
    return isinstance(farming, dict) and farming.get("required") is True

def _bool_category_value(category_values: dict, category_code: str, field_code: str):
    """반환: (True/False/None(모름), value_status)."""
    row = category_values.get((category_code, field_code))
    if row is None:
        return None, "NOT_ENTERED"
    if row.value_status != "KNOWN":
        return None, row.value_status
    return row.value in ("true", "True", "1"), "KNOWN"

def _evaluate_bool_condition(conditions: dict, category_code: str, program_wants: bool,
                             category_values: dict, matched: list, unknown: list) -> bool:
    """가구·농업처럼 "예/아니오"로 비교 가능한 조건 하나를 평가한다. 제외(나이처럼 확실한 불일치)면
    False를 돌려줘 호출부가 그 사업을 통째로 뺄 수 있게 한다."""
    if not program_wants:
        if _has_stated_condition(conditions.get(category_code)):
            unknown.append({"condition": category_code, "ask_sentence": ASK_SENTENCES[category_code]})
        return True
    field_code = CATEGORY_VALUE_FIELDS[category_code]
    value, status = _bool_category_value(category_values, category_code, field_code)
    if status == "KNOWN":
        if value:
            matched.append({"condition": category_code, "member_field": field_code})
        else:
            return False  # 불일치 — 이 사업은 제외
    elif status == "NOT_APPLICABLE":
        return False  # 명세 3.7: NOT_APPLICABLE은 조건 불일치로 처리
    elif status == "DECLINED":
        unknown.append({"condition": category_code, "ask_sentence": None})  # 다시 묻지 않음
    else:
        unknown.append({"condition": category_code, "ask_sentence": ASK_SENTENCES[category_code]})
    return True

def _evaluate_welfare_match(conditions: dict | None, member_age: int, category_values: dict):
    """반환: (match_level, matched_conditions, unknown_conditions) 또는 None(불일치로 제외)."""
    matched: list[dict] = []
    unknown: list[dict] = []
    if conditions:
        age = conditions.get("age")
        if isinstance(age, dict) and (age.get("min") is not None or age.get("max") is not None):
            lo, hi = age.get("min"), age.get("max")
            if (lo is not None and member_age < lo) or (hi is not None and member_age > hi):
                return None
            matched.append({"condition": "age", "member_field": "birth_date"})

        if not _evaluate_bool_condition(conditions, "household", _household_wants_one_person(conditions),
                                        category_values, matched, unknown):
            return None
        if not _evaluate_bool_condition(conditions, "farming", _farming_requires_farmer(conditions),
                                        category_values, matched, unknown):
            return None

        for field in ("residency", "income", "housing", "special_protection", "existing_support_exclusion"):
            if _has_stated_condition(conditions.get(field)):
                unknown.append({"condition": field, "ask_sentence": ASK_SENTENCES[field]})
    level = "needs_check" if unknown else "likely"
    return level, matched, unknown

def _welfare_application_period(p: WelfareProgram) -> dict | None:
    if p.application_start or p.application_end:
        return {"start": p.application_start, "end": p.application_end}
    if p.application_period_text:
        return {"text": p.application_period_text}
    return None


@router.post("/me/welfare-matches", response_model=WelfareMatchesOut, summary="API-INF-01 맞춤 안내 조회 (G5)")
async def welfare_matches(data: WelfareMatchIn = WelfareMatchIn(),
                          member: dict = Depends(require_member),
                          db: AsyncSession = Depends(get_session)):
    mid = uuid.UUID(member["member_id"])
    m = await db.get(Member, mid)
    member_age = _member_age(m.birth_date, date.today())
    category_values = {(r.category_code, r.field_code): r for r in (await db.execute(
        select(MemberCategoryValue).where(MemberCategoryValue.member_id == mid))).scalars().all()}

    rows = await listed_programs(db)
    items: list[WelfareMatchItemOut] = []
    excluded_count = 0
    reason_labels = {"age": "나이가", "household": "가구 조건이", "farming": "농사 조건이"}
    for p in rows:
        result = _evaluate_welfare_match(p.eligibility_conditions, member_age, category_values)
        if result is None:
            excluded_count += 1
            continue
        level, matched, unknown = result
        reason_sentences = [f"{reason_labels[c['condition']]} 맞아요." for c in matched
                            if c["condition"] in reason_labels]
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


# ── 목적별 동의 [백엔드 추가] 261022 — 명세 5.3 CNS ──────────────
# welfare-matches는 아직 이 동의를 확인하지 않는다(팀 결정 261022) — 동의를 받는 대화 화면이
# 아직 없어서, 지금 게이트를 켜면 모든 회원이 막힌다. 테이블·API만 먼저 만들어 두고,
# 프론트·모델 쪽에 동의 화면이 생기면 welfare_matches 쪽에 CONSENT_REQUIRED 확인을 추가한다.
CONSENT_PURPOSES = ("welfare_matching", "sms", "protected_info", "biometric")


class ConsentIn(BaseModel):
    purpose: Literal["welfare_matching", "sms", "protected_info", "biometric"]
    agreed: bool

class ConsentOut(BaseModel):
    purpose: str
    agreed: bool
    agreed_at: datetime | None
    withdrawn_at: datetime | None


@router.post("/me/consents", response_model=ConsentOut, summary="목적별 동의·철회")
async def save_consent(data: ConsentIn, member: dict = Depends(require_member), db: AsyncSession = Depends(get_session)):
    mid = uuid.UUID(member["member_id"])
    row = (await db.execute(select(Consent).where(
        Consent.member_id == mid, Consent.purpose == data.purpose))).scalars().first()
    if row is None:
        row = Consent(consent_id=uuid.uuid4(), member_id=mid, purpose=data.purpose, source="키오스크")
        db.add(row)
    now = datetime.now(timezone.utc)
    row.agreed = data.agreed
    if data.agreed:
        row.agreed_at = now
        row.withdrawn_at = None
    else:
        row.withdrawn_at = now
    await db.commit()
    return ConsentOut(purpose=row.purpose, agreed=row.agreed,
                      agreed_at=row.agreed_at, withdrawn_at=row.withdrawn_at)


# ── 회원 정보 값 채우기(11종 분류, 하나씩) [백엔드 추가] 261022 ──────────
# welfare-matches 응답의 unknown_conditions[].ask_sentence로 물어본 것에 대한 답을 저장한다.
# 지금 실제 비교 로직이 있는 건 household/farming뿐이라 category_code도 그 둘만 받는다
# (나머지는 저장해도 아직 비교에 쓰이지 않음 — 비교 로직 추가되면 자동으로 쓰이게 된다).
class CategoryValueIn(BaseModel):
    category_code: Literal["residency", "household", "income", "housing",
                           "farming", "special_protection", "existing_support_exclusion"]
    field_code: str
    value: str | None = None
    value_status: Literal["KNOWN", "UNKNOWN", "NOT_ENTERED", "DECLINED", "NOT_APPLICABLE"] = "KNOWN"

class CategoryValueOut(BaseModel):
    category_code: str
    field_code: str
    value: str | None
    value_status: str
    last_confirmed_at: datetime | None


# [백엔드 추가] 261028 FE 요청(내 정보 > 복지 관심 화면) — 저장된 답을 다시 보여주려고 추가.
# household/lives_alone · farming/is_farmer 두 줄은 저장이 없어도 NOT_ENTERED로 항상 내려준다
# (FE가 "아직 안 물어봄"과 "주민이 모른다고 답함"을 구분해서 보여줄 수 있게). 보호 정보(is_protected)는
# 이 화면이 protected_info 동의 확인 없이 열리므로 뺀다.
class CategoryValuesOut(BaseModel):
    items: list[CategoryValueOut]


@router.get("/me/category-values", response_model=CategoryValuesOut, summary="맞춤 안내용 회원 정보 값 읽기")
async def list_category_values(member: dict = Depends(require_member),
                               db: AsyncSession = Depends(get_session)):
    mid = uuid.UUID(member["member_id"])
    rows = (await db.execute(
        select(MemberCategoryValue).where(
            MemberCategoryValue.member_id == mid,
            MemberCategoryValue.is_protected.is_(False),
        ))).scalars().all()
    found = {(r.category_code, r.field_code): r for r in rows}

    items: list[CategoryValueOut] = []
    for category_code, field_code in CATEGORY_VALUE_FIELDS.items():
        r = found.pop((category_code, field_code), None)
        items.append(CategoryValueOut(
            category_code=category_code, field_code=field_code,
            value=r.value if r else None,
            value_status=r.value_status if r else "NOT_ENTERED",
            last_confirmed_at=r.last_confirmed_at if r else None))
    for r in found.values():
        items.append(CategoryValueOut(
            category_code=r.category_code, field_code=r.field_code, value=r.value,
            value_status=r.value_status, last_confirmed_at=r.last_confirmed_at))
    return CategoryValuesOut(items=items)


def _protected_field_denied() -> AppError:
    return AppError("PROTECTED_FIELD_DENIED", 403, "보호 정보는 키오스크에서 바꿀 수 없음", "none", ["이 정보는 여기서 바꿀 수 없어요."])


@router.put("/me/category-values", response_model=CategoryValueOut, summary="맞춤 안내용 회원 정보 값 채우기(11종 분류, 하나씩)")
async def save_category_value(data: CategoryValueIn, member: dict = Depends(require_member),
                              db: AsyncSession = Depends(get_session)):
    # [백엔드 추가] 261102 — 명세 v15.5 API-INF-10: special_protection(장애·장기요양 등)은
    # 지자체가 넣는 보호 정보라 키오스크 주민 진술로 넣거나 덮어쓸 수 없다. 허용하면
    # is_protected=False로 들어가 공용 조회(GET /me/category-values)에 그대로 노출된다.
    if data.category_code == "special_protection":
        raise _protected_field_denied()
    if data.value_status == "KNOWN" and not data.value:
        raise AppError("VALIDATION_FAILED", 400, "KNOWN인데 값이 없음", "reprompt",
                       ["값을 다시 말씀해 주세요."])
    # [백엔드 추가] 261102 — 명세 v15.5 3.7 "모름을 0·빈 값으로 저장하지 않음": KNOWN이
    # 아닌 상태(UNKNOWN·NOT_ENTERED 등)에는 value를 같이 저장하지 않는다.
    if data.value_status != "KNOWN" and data.value:
        raise AppError("VALIDATION_FAILED", 400, "KNOWN이 아닌데 값이 있음", "reprompt",
                       ["값을 다시 말씀해 주세요."])
    mid = uuid.UUID(member["member_id"])
    row = await db.get(MemberCategoryValue, (mid, data.category_code, data.field_code))
    now = datetime.now(timezone.utc)
    # [백엔드 추가] 261102 — PM 결정(변경 이력 남기기): 덮어쓰기 전에 이전 값을 기억해 둔다.
    old_value, old_status = (None, "NOT_ENTERED") if row is None else (row.value, row.value_status)
    if row is None:
        row = MemberCategoryValue(member_id=mid, category_code=data.category_code, field_code=data.field_code,
                                  value=data.value, value_status=data.value_status,
                                  source="주민 진술", last_confirmed_at=now)
        db.add(row)
    else:
        # [백엔드 추가] 261102 — 명세 v15.5: 기존 행이 이미 보호 처리(is_protected=True)된
        # 값이면(예: 지자체가 넣은 장애 등록 값) 키오스크 주민 진술로 덮어쓰지 않는다.
        if row.is_protected:
            raise _protected_field_denied()
        row.value, row.value_status = data.value, data.value_status
        row.source, row.last_confirmed_at = "주민 진술", now
    # [백엔드 추가] 261102 — 명세 v15.5 + PM 결정(변경 이력): 저장 때 감사 로그에 이전 값 → 새 값을 남긴다.
    change_detail = f"{old_status}({old_value or '-'}) → {data.value_status}({data.value or '-'})"
    write_audit(db, stage="SAVE", actor_type="MEMBER", result="SUCCESS",
                session_id=uuid.UUID(member["session_id"]), member_id=mid,
                target_type="member_category_value", target_id=f"{data.category_code}:{data.field_code}",
                detail=change_detail)
    await db.commit()
    return CategoryValueOut(category_code=row.category_code, field_code=row.field_code, value=row.value,
                            value_status=row.value_status, last_confirmed_at=row.last_confirmed_at)
