# ============================================================
# 공지 API — 명세서 v15
#   GET  /api/notices                             유효 공지 목록      MVP-03 = API-NTC-01
#   GET  /api/notices/{noticeId}                  공지 내용           MVP-04 = API-NTC-02
#   POST /api/notices/{noticeId}/playback-events  읽기 기록·버전 확인  MVP-05 = API-NTC-03
#   POST /api/notices/{noticeId}/questions        공지 추가 질문       MVP-06 = API-NTC-04
#   POST   /api/notices/{noticeId}/interest       관심 등록(저장)      [백엔드 추가] 261125
#   DELETE /api/notices/{noticeId}/interest       관심 등록 취소       [백엔드 추가] 261125
# 본인 확인은 필요 없다(비회원도 볼 수 있다). 다만 유효한 세션 토큰(Authorization: Bearer + X-Kiosk-Key)은 필요하다.
# 마을은 세션을 시작한 단말의 마을로 정한다. (관심 등록은 회원만 — 복지 관심 등록과 같다)
# ============================================================
import re
import uuid
from datetime import date, datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_session
from app.core.errors import AppError, notice_unavailable
from app.core.kiosk import require_member, require_valid_session
from app.core.search import (
    SEMANTIC_MAX_DISTANCE,
    SEMANTIC_TOP_K,
    embed_sq,
    matched_terms_count,
    q_match_clause,
    search_terms,
)
from app.core.time import now_kst
from app.models.mvp import (
    Notice,
    NoticeEvent,
    NoticeInterest,
    NoticeQna,
    NoticeTargetVillage,
    NoticeVersion,
)

router = APIRouter()


CATEGORY_LABELS = {
    "BUS": "버스 시간",
    "NOTICE": "공지사항",
    "LOCAL": "지역별 소식",
}
# [백엔드 수정] 261029 — WELFARE은 뺐다. 화면(마을 공지 메뉴)의 "복지" 타일은 이 공지 API가
# 아니라 /api/welfare-programs로만 채워져서, 공지의 WELFARE 분류는 실제로 쓰는 곳이 없었다
# (scripts/seed_welfare.py가 개발 중 가짜 복지 자료를 만들 때만 썼던 것 — 지금은
# scripts/import_welfare_yeongam.py로 실제 자료를 받는다). 팀 결정 2026-10-29.

# [백엔드 추가] 260929 — 공지를 누가 올렸는지(화면의 "지자체 공지"/"마을이장 공지" 구분용).
# category(주제 분류)와는 별개의 값이다. 지금은 전부 LOCAL_GOV.
SOURCE_LABELS = {
    "LOCAL_GOV": "지자체",
    "VILLAGE_HEAD": "이장님",
}

NOT_STATED = "not_stated"   # 공지에 안내되어 있지 않은 항목 (화면이 '공지에 안내되어 있지 않아요'로 표시)


class NoticeCategory(BaseModel):
    code: str
    label: str


class NoticeOrigin(BaseModel):  # [백엔드 추가] 260929 — 기존 "source"(공지 원문 출처 텍스트)와 이름이 겹치지 않게 origin으로 지음
    code: str
    label: str


class NoticeItem(BaseModel):
    notice_id: uuid.UUID
    version_no: int
    category: NoticeCategory
    origin: NoticeOrigin  # [백엔드 추가] 260929 — "지자체 공지"/"마을이장 공지" 화면 구분은 이 값으로
    # [백엔드 수정] 260929 — 모델(app/ai/services/notice_service.py)이 notice_source 키로 읽어서
    # origin과 같은 값을 이 이름으로도 같이 내려줌(코드만, {code,label} 아님). 프론트는 origin을 쓴다.
    notice_source: str
    title: str
    publish_start: datetime
    as_of: datetime
    event_date: str | None = None    # 공지 원문에 명시된 일정 (MVP-03)
    application_deadline: str | None = None  # [백엔드 수정] 261022 — 프론트 요청(신청 마감 표시), 목록에도 추가(상세엔 이미 있었음)
    # [백엔드 추가] 261116 — AI 요청(261115, q 검색): 목록에 제목만 있어 실제로는 제목만 검색되던 문제.
    # easy_description 앞부분(검색·읽어 주기용 요약). 너무 길면 잘라서 내려준다.
    summary: str | None = None
    # [백엔드 추가] 261125 — AI 요청(하이브리드 검색 1단계, 선택 항목): q 검색어 중 이 항목에서
    # 몇 개가 맞았는지(0~len(q)). q 없이 받은 목록은 항상 0 — AI가 이 값으로 다시 정렬할 수 있다.
    matched_terms: int = 0


class NoticeListOut(BaseModel):
    items: list[NoticeItem]
    next_cursor: str | None
    is_empty: bool


class NoticeSearchItem(NoticeItem):  # [백엔드 추가] 261125 — AI 요청(하이브리드 검색 3단계)
    # KEYWORD(글자검색) | SEMANTIC(뜻검색). AI가 KEYWORD 묶음 -> SEMANTIC 묶음 순서를 지키는 데 쓴다.
    match: Literal["KEYWORD", "SEMANTIC"]


class NoticeSearchIn(BaseModel):  # 기존 GET /notices의 조건 + sq
    category: str | None = None
    date: str | None = None
    q: list[str] | None = None
    source: str | None = None
    limit: int = 4
    cursor: str | None = None
    # [백엔드 추가] 261125 — 사용자가 말한 문장 그대로. GET 쿼리문자열에 두면 Caddy·백엔드
    # 요청 로그에 발화가 그대로 남아서, 로그에 남지 않는 POST 본문으로만 받는다(요청서 3단계).
    sq: str | None = None


class NoticeSearchOut(BaseModel):
    items: list[NoticeSearchItem]
    next_cursor: str | None
    is_empty: bool


class NoticeDetailOut(BaseModel):
    notice_id: uuid.UUID
    version_no: int
    latest_version_no: int
    changed: bool
    category: NoticeCategory
    origin: NoticeOrigin  # [백엔드 추가] 260929
    notice_source: str  # [백엔드 수정] 260929 — 모델이 notice_source 키로 읽음(origin과 같은 값)
    title: str
    easy_description: str | None
    original_text: str | None
    text_kind: Literal["easy_description", "original_text"]   # 화면에 보여줄 본문이 어느 쪽인지 (구분 표시)
    provider_org: str
    as_of: datetime
    fields: dict[str, str]           # 항목: 값 또는 not_stated (NTC-02)
    # MVP-04 는 같은 항목을 위쪽에 하나씩 나열한다. 값이 없으면 null.
    event_date: str | None = None
    event_place: str | None = None
    application_deadline: str | None = None
    target_conditions: str | None = None
    preparation: str | None = None
    cost: str | None = None
    how_to_apply: str | None = None
    contact: str | None = None
    operating_hours: str | None = None
    source: str | None = None
    read_sentences: list[str]        # TTS 로 읽어 줄 문장들


FIELD_NAMES = ["event_date", "event_place", "application_deadline", "target_conditions",
               "preparation", "cost", "how_to_apply", "contact", "operating_hours", "source"]


def _category(code: str) -> NoticeCategory:
    return NoticeCategory(code=code, label=CATEGORY_LABELS.get(code, code))


def _origin(code: str) -> NoticeOrigin:  # [백엔드 추가] 260929
    return NoticeOrigin(code=code, label=SOURCE_LABELS.get(code, code))


def _sentences(text: str | None, limit: int = 30) -> list[str]:
    if not text:
        return []
    parts = re.split(r"(?<=[.!?。])\s+|\n+", text.strip())
    return [p.strip() for p in parts if p.strip()][:limit]


_EVENT_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")

SUMMARY_MAX_LEN = 200  # [백엔드 추가] 261116


def _summary(easy_description: str | None) -> str | None:
    if not easy_description:
        return None
    text = easy_description.strip()
    return text if len(text) <= SUMMARY_MAX_LEN else text[:SUMMARY_MAX_LEN] + "…"


def _notice_fields(n: Notice, v: NoticeVersion, matched_terms: int = 0) -> dict:
    """NoticeItem(목록)의 공통 필드. [백엔드 추가] 261125 — GET /notices와 POST /notices/search가
    같은 항목 모양을 쓰게 한다(검색은 match 필드만 더 붙인다)."""
    return dict(
        notice_id=n.notice_id, version_no=v.version_no, category=_category(v.category_code),
        origin=_origin(n.source_type),  # [백엔드 추가] 260929
        notice_source=n.source_type,  # [백엔드 수정] 260929
        title=v.title, publish_start=v.publish_start, as_of=v.as_of, event_date=v.event_date,
        application_deadline=v.application_deadline,  # [백엔드 수정] 261022
        summary=_summary(v.easy_description),  # [백엔드 추가] 261116
        matched_terms=matched_terms)  # [백엔드 추가] 261125 — q 중 몇 개가 맞았는지(하이브리드 검색 1단계)


def _event_date_passed(event_date: str | None, today: date) -> bool:
    """[백엔드 추가] 261023 — event_date가 'YYYY-MM-DD'로만 깔끔하게 적혀 있고 그 날짜가
    지났을 때만 끝났다고 본다. 시각·기간("부터 약 한 달")·반복("매주 금요일")·모호한 표기는
    끝났는지 단정할 수 없으니 그대로 보여준다(팀 결정: 단정하지 않고 알려주기)."""
    if not event_date or not _EVENT_DATE_RE.match(event_date.strip()):
        return False
    return date.fromisoformat(event_date.strip()) < today


def _latest_notice_version_ids(village_id: uuid.UUID, category: str | None,
                                source: str | None, date_filter: str | None):
    """이 마을에 공개된(게시 중, 게시 시작 후) 공지마다 최신 버전 하나의 notice_version_id만
    고르는 서브쿼리(DISTINCT ON). [백엔드 추가] 261125 — 글자검색(_village_notices)·뜻검색
    (_semantic_notices)이 "같은 조건 안에서" 찾도록 같은 서브쿼리를 공유한다(요청서 3단계)."""
    base_where = (NoticeTargetVillage.village_id == village_id,
                  Notice.status == "PUBLISHED",
                  NoticeVersion.publish_start <= datetime.now(timezone.utc))
    latest_ids = (select(NoticeVersion.notice_version_id)
                  .join(Notice, Notice.notice_id == NoticeVersion.notice_id)
                  .join(NoticeTargetVillage, NoticeTargetVillage.notice_id == Notice.notice_id)
                  .where(*base_where)
                  .distinct(NoticeVersion.notice_id)
                  .order_by(NoticeVersion.notice_id, NoticeVersion.version_no.desc()))
    if category:
        latest_ids = latest_ids.where(NoticeVersion.category_code == category)
    if source:
        latest_ids = latest_ids.where(Notice.source_type == source)
    if date_filter:
        # 명세 v15.2: date(선택) — 공지 원문에 명시된 일정(event_date) 기준으로 거른다
        latest_ids = latest_ids.where(NoticeVersion.event_date == date_filter)
    return latest_ids


def _drop_past_events(results: list, date_filter: str | None) -> list:
    """[백엔드 수정] 261023 — 행사 날짜(event_date)가 이미 지난 공지는 안 보여준다(팀 결정).
    date_filter로 특정 날짜를 직접 찾는 경우는(과거 공지를 일부러 찾는 것일 수 있어) 그대로 둔다."""
    if date_filter:
        return results
    today = now_kst().date()
    return [nv for nv in results if not _event_date_passed(nv[1].event_date, today)]


async def _village_notices(db: AsyncSession, village_id: uuid.UUID, category: str | None,
                            date_filter: str | None = None, q: list[str] | None = None,
                            source: str | None = None):
    """이 마을에 공개된 공지의 최신 버전들 중 q(검색어)에 맞는 것, 게시 시작이 최근인 순.
    [백엔드 수정] 261116 — AI 요청(261115): q(검색어)·source(출처) 추가. q는 버전마다 다른
    title·easy_description을 보는 거라, 먼저 최신 버전을 고른 뒤에 걸러야 옛 버전 제목이 안 걸린다.
    [백엔드 수정] 261125 — AI 요청(하이브리드 검색 1단계): q 필터를 Python에서 SQL(pg_trgm ILIKE)로
    옮긴다. 최신 버전 선택도 SQL(DISTINCT ON)로 먼저 고른 뒤, 그 위에 q 조건을 건다 — 옛 버전의
    제목이 q에 맞아도 최신 버전이 안 맞으면 걸리지 않게(기존 동작과 동일).
    [백엔드 추가] 261125 — AI 요청(선택 항목): q 검색어가 많이 맞을수록 앞에 오게 다시 세운다
    (게시 시작 순서는 같은 matched_terms 안에서의 순서로 그대로 남는다 — 안정 정렬)."""
    terms = search_terms(q)
    latest_ids = _latest_notice_version_ids(village_id, category, source, date_filter)
    stmt = (select(Notice, NoticeVersion)
            .join(NoticeVersion, NoticeVersion.notice_id == Notice.notice_id)
            .where(NoticeVersion.notice_version_id.in_(latest_ids)))
    match_clause = q_match_clause(terms, NoticeVersion.title, NoticeVersion.easy_description)
    if match_clause is not None:
        stmt = stmt.where(match_clause)
    stmt = stmt.order_by(NoticeVersion.publish_start.desc(), NoticeVersion.version_no.desc())
    results = (await db.execute(stmt)).all()
    if terms:
        results = sorted(results, key=lambda nv: -matched_terms_count(terms, nv[1].title, nv[1].easy_description))
    return _drop_past_events(results, date_filter)


async def _semantic_notices(db: AsyncSession, village_id: uuid.UUID, category: str | None,
                             date_filter: str | None, source: str | None, sq: str | None,
                             exclude_notice_ids: set[uuid.UUID]) -> list:
    """뜻 검색(의미 검색) — AI 요청(하이브리드 검색 3단계, 261125). sq(발화 그대로)를 임베딩해
    글자검색과 같은 조건 안에서 코사인 거리가 가까운 상위 SEMANTIC_TOP_K건만, 그중 거리가
    SEMANTIC_MAX_DISTANCE보다 먼 건 뺀다. sq 임베딩이 실패하거나 느리면(SQ_EMBED_TIMEOUT_SEC)
    빈 목록(글자검색 결과만 쓰게)을 돌려준다 — 500을 내지 않는다."""
    vector = await embed_sq(sq)
    if vector is None:
        return []
    latest_ids = _latest_notice_version_ids(village_id, category, source, date_filter)
    distance = NoticeVersion.embedding.cosine_distance(vector)
    stmt = (select(Notice, NoticeVersion, distance.label("distance"))
            .join(NoticeVersion, NoticeVersion.notice_id == Notice.notice_id)
            .where(NoticeVersion.notice_version_id.in_(latest_ids), NoticeVersion.embedding.isnot(None)))
    if exclude_notice_ids:
        stmt = stmt.where(Notice.notice_id.notin_(exclude_notice_ids))
    stmt = stmt.order_by(distance).limit(SEMANTIC_TOP_K)
    rows = (await db.execute(stmt)).all()
    results = [(n, v) for n, v, dist in rows if dist is not None and dist <= SEMANTIC_MAX_DISTANCE]
    return _drop_past_events(results, date_filter)


async def _published_notice(db: AsyncSession, notice_id: uuid.UUID, village_id: uuid.UUID) -> Notice:
    """이 마을에 공개된 게시 중 공지. 없거나 내려갔으면 NOTICE_UNAVAILABLE(410)."""
    notice = (await db.execute(
        select(Notice).join(NoticeTargetVillage, NoticeTargetVillage.notice_id == Notice.notice_id)
        .where(Notice.notice_id == notice_id, NoticeTargetVillage.village_id == village_id,
               Notice.status == "PUBLISHED"))).scalar_one_or_none()
    if notice is None:
        raise notice_unavailable()
    return notice


async def _versions(db: AsyncSession, notice_id: uuid.UUID, version_no: int):
    version = (await db.execute(select(NoticeVersion).where(
        NoticeVersion.notice_id == notice_id, NoticeVersion.version_no == version_no)
    )).scalar_one_or_none()
    latest = (await db.execute(select(NoticeVersion.version_no).where(
        NoticeVersion.notice_id == notice_id).order_by(NoticeVersion.version_no.desc()).limit(1)
    )).scalar_one_or_none()
    return version, latest


# ── 공지 목록 (MVP-03) ────────────────────────────────────────
@router.get("/notices", response_model=NoticeListOut,
            tags=["notice"], summary="API-NTC-01 유효 공지 목록 (MVP-03)")
async def get_notices(
    category: str | None = Query(default=None, description="BUS | NOTICE | LOCAL"),
    date: str | None = Query(default=None, description="원문에 명시된 일정(event_date) 기준으로 거르기"),
    q: list[str] | None = Query(default=None, description="[백엔드 추가] 261116 — 검색어(여러 번 가능: ?q=노인&q=교육), 제목·요약에서 하나라도 맞으면 포함"),
    source: str | None = Query(default=None, description="[백엔드 추가] 261116 — LOCAL_GOV | VILLAGE_HEAD, 그 출처 공지만"),
    limit: int = Query(default=4, ge=1, le=20),
    cursor: str | None = Query(default=None),
    session: dict = Depends(require_valid_session),
    db: AsyncSession = Depends(get_session),
):
    terms = search_terms(q)
    rows = await _village_notices(db, uuid.UUID(session["village_id"]), category, date, q, source)
    start = int(cursor) if cursor and cursor.isdigit() else 0
    page = rows[start:start + limit]
    items = [NoticeItem(**_notice_fields(n, v, matched_terms_count(terms, v.title, v.easy_description)))
             for n, v in page]
    return NoticeListOut(items=items,
                         next_cursor=str(start + limit) if start + limit < len(rows) else None,
                         is_empty=len(rows) == 0)


# ── 공지 하이브리드 검색 (AI 요청 261125, 3단계) ──────────────────
@router.post("/notices/search", response_model=NoticeSearchOut,
             tags=["notice"], summary="AI 요청(하이브리드 검색 3단계) 글자+뜻 검색")
async def search_notices(
    data: NoticeSearchIn,
    session: dict = Depends(require_valid_session),
    db: AsyncSession = Depends(get_session),
):
    village_id = uuid.UUID(session["village_id"])
    terms = search_terms(data.q)
    keyword_rows = await _village_notices(db, village_id, data.category, data.date, data.q, data.source)
    keyword_notice_ids = {n.notice_id for n, _ in keyword_rows}
    # sq가 있을 때만 뜻 검색(같은 조건, 이미 글자검색에 나온 공지는 빼고). 글자검색 결과를 먼저,
    # 뜻 검색 결과를 뒤에 붙인다(점수를 섞지 않는다 — 요청서 3단계 "RRF처럼 섞지 않는다").
    semantic_rows = await _semantic_notices(
        db, village_id, data.category, data.date, data.source, data.sq, keyword_notice_ids)

    rows = [(n, v, "KEYWORD") for n, v in keyword_rows] + [(n, v, "SEMANTIC") for n, v in semantic_rows]
    start = int(data.cursor) if data.cursor and data.cursor.isdigit() else 0
    page = rows[start:start + data.limit]
    items = [NoticeSearchItem(
        **_notice_fields(n, v, matched_terms_count(terms, v.title, v.easy_description) if match == "KEYWORD" else 0),
        match=match) for n, v, match in page]
    return NoticeSearchOut(items=items,
                           next_cursor=str(start + data.limit) if start + data.limit < len(rows) else None,
                           is_empty=len(rows) == 0)


# ── 공지 내용 (MVP-04) ────────────────────────────────────────
@router.get("/notices/{noticeId}", response_model=NoticeDetailOut,
            tags=["notice"], summary="API-NTC-02 공지 내용 (MVP-04)")
async def get_notice_detail(
    noticeId: uuid.UUID,
    version_no: int = Query(..., description="목록에서 고른 버전"),
    session: dict = Depends(require_valid_session),
    db: AsyncSession = Depends(get_session),
):
    notice = await _published_notice(db, noticeId, uuid.UUID(session["village_id"]))
    version, latest = await _versions(db, noticeId, version_no)
    if version is None:
        raise notice_unavailable(latest)

    values = {name: getattr(version, name) for name in FIELD_NAMES}
    body_kind = "easy_description" if version.easy_description else "original_text"
    body = version.easy_description or version.original_text
    return NoticeDetailOut(
        notice_id=notice.notice_id, version_no=version.version_no, latest_version_no=latest,
        changed=version.version_no != latest, category=_category(version.category_code),
        origin=_origin(notice.source_type),  # [백엔드 추가] 260929
        notice_source=notice.source_type,  # [백엔드 수정] 260929
        title=version.title, easy_description=version.easy_description,
        original_text=version.original_text, text_kind=body_kind,
        provider_org=notice.provider_org, as_of=version.as_of,
        fields={k: (v if v else NOT_STATED) for k, v in values.items()},
        read_sentences=[version.title, *_sentences(body)],
        **values)


# ── 읽기 기록 · 버전 확인 (MVP-05) ─────────────────────────────
class PlaybackEventIn(BaseModel):
    version_no: int
    # MVP-05: start · pause · resume · replay · complete · fail   /   NTC-03: start · complete · stop · fail
    event: Literal["start", "pause", "resume", "replay", "complete", "stop", "fail"]
    sentence_index: int | None = None
    error_code: str | None = None


@router.post("/notices/{noticeId}/playback-events", tags=["notice"],
             summary="API-NTC-03 공지 읽기 기록·버전 확인 (MVP-05)")
async def record_playback_event(
    noticeId: uuid.UUID, data: PlaybackEventIn,
    session: dict = Depends(require_valid_session),
    db: AsyncSession = Depends(get_session),
):
    if data.sentence_index is not None and data.sentence_index < 0:
        raise AppError("VALIDATION_FAILED", 400, "필수값 누락 또는 형식 오류", "reprompt",
                       ["입력한 내용을 다시 확인해 주세요."],
                       field_errors=[{"field": "sentence_index", "reason": "invalid"}])
    await _published_notice(db, noticeId, uuid.UUID(session["village_id"]))
    version, latest = await _versions(db, noticeId, data.version_no)
    if version is None:
        raise notice_unavailable(latest)

    db.add(NoticeEvent(
        notice_event_id=uuid.uuid4(), notice_id=noticeId,
        notice_version_id=version.notice_version_id,
        session_id=uuid.UUID(session["session_id"]), event_type=data.event,
        sentence_index=data.sentence_index))
    await db.commit()

    # 읽는 도중 공지가 새 버전으로 바뀌었으면 읽기를 멈추게 한다 (게시 중단은 위에서 NOTICE_UNAVAILABLE)
    return {"recorded": True, "latest_version_no": latest, "latest_version": latest,
            "stop_required": data.version_no != latest}


# ── 공지 추가 질문 (MVP-06) ────────────────────────────────────
class NoticeQuestionIn(BaseModel):
    # 명세 v15.2: version_no 가 없으면(= 공지를 아직 고르지 않음) NOTICE_NOT_SELECTED,
    # topic·question_text 가 둘 다 없으면 VALIDATION_FAILED. 그래서 version_no 를 필수로 두지 않고
    # 아래 핸들러에서 직접 구분해서 오류를 낸다(필수로 두면 FastAPI 가 항상 VALIDATION_FAILED 로만 처리함).
    version_no: int | None = None
    topic: Literal["when", "where", "preparation", "how_to_apply", "eligibility"] | None = None
    question_text: str | None = None


TOPIC_FIELDS = {
    "when": ("event_date", "application_deadline"),
    "where": ("event_place",),
    "preparation": ("preparation",),
    "how_to_apply": ("how_to_apply",),
    "eligibility": ("target_conditions",),
}
TOPIC_KEYWORDS = {
    "when": ("언제", "날짜", "몇 시", "시간", "기한", "마감"),
    "where": ("어디", "장소", "위치"),
    "preparation": ("준비", "가져", "챙"),
    "how_to_apply": ("신청", "접수", "어떻게"),
    "eligibility": ("대상", "누구", "조건", "자격"),
}
FIELD_LABELS = {"event_date": "일정", "application_deadline": "신청 마감", "event_place": "장소",
                "preparation": "준비물", "how_to_apply": "신청 방법", "target_conditions": "대상"}

def _both_shapes(out: dict) -> dict:
    """명세 요약 카드(result, read_sentences)와 본문(result_type, answer_sentences)의 모양을 함께 준다.
    두 모양이 명세 안에서 서로 달라 정리되기 전까지, 프론트가 어느 쪽을 읽어도 되게 한다."""
    return {**out, "result_type": out["result"], "answer_sentences": out["read_sentences"],
            # 명세 v15.2: contact_method 이름과 admin_connect_option(시연 단계는 항상 false)이 빠져 있었음
            "contact_method": out.get("contact"), "admin_connect_option": False}


def _evidence(version: NoticeVersion, *, field: str | None = None, qna_id: str | None = None) -> dict:
    """명세 v15.2: evidence{doc_ref, field 또는 qna_id, version_no, as_of}. doc_ref 는 공지 원문 출처(source)를 쓴다."""
    out = {"doc_ref": version.source, "version_no": version.version_no, "as_of": version.as_of}
    if field is not None:
        out["field"] = field
    if qna_id is not None:
        out["qna_id"] = qna_id
    return out


@router.post("/notices/{noticeId}/questions", tags=["notice"],
             summary="API-NTC-04 공지 추가 질문 (MVP-06) — 등록된 항목과 검토된 질문·답 안에서만 답함")
async def ask_notice_question(
    noticeId: uuid.UUID, data: NoticeQuestionIn,
    session: dict = Depends(require_valid_session),
    db: AsyncSession = Depends(get_session),
):
    # 명세 v15.2 오류 표: version_no 없음(공지를 안 골랐음) = NOTICE_NOT_SELECTED,
    # topic·question_text 둘 다 없음 = VALIDATION_FAILED. (예전 코드는 이 둘이 서로 바뀌어 있었음)
    if data.version_no is None:
        raise AppError("NOTICE_NOT_SELECTED", 400, "version_no 가 필요함", "reprompt",
                       ["공지를 먼저 골라 주세요."])
    if not data.topic and not (data.question_text or "").strip():
        raise AppError("VALIDATION_FAILED", 400, "topic 또는 question_text 가 필요함", "reprompt",
                       ["무엇이 궁금하신지 말씀해 주세요."],
                       field_errors=[{"field": "topic", "reason": "missing"},
                                     {"field": "question_text", "reason": "missing"}])
    await _published_notice(db, noticeId, uuid.UUID(session["village_id"]))
    version, latest = await _versions(db, noticeId, data.version_no)
    if version is None:
        raise notice_unavailable(latest)

    contact = version.contact
    topic = data.topic
    question = (data.question_text or "").strip()

    # 1) 검토된 질문·답(notice_qna)에 같은 질문이 있으면 그 답을 쓴다
    if question:
        qnas = (await db.execute(select(NoticeQna).where(
            NoticeQna.notice_id == noticeId,
            NoticeQna.notice_version_id == version.notice_version_id))).scalars().all()
        for qna in qnas:
            if qna.question.strip() == question or qna.question.strip() in question:
                return _both_shapes({"result": "answered", "answer_text": qna.answer,
                        "evidence": _evidence(version, qna_id=str(qna.notice_qna_id)),
                        "contact": contact, "read_sentences": _sentences(qna.answer)})
        # 2) 질문 말에서 주제를 찾는다
        if not topic:
            topic = next((t for t, words in TOPIC_KEYWORDS.items()
                          if any(w in question for w in words)), None)

    # 3) 주제에 해당하는 등록 항목이 있으면 그 값을 그대로 답한다 (없는 내용은 만들지 않는다)
    if topic:
        for field in TOPIC_FIELDS[topic]:
            value = getattr(version, field)
            if value:
                answer = f"{FIELD_LABELS[field]}은(는) {value}"
                return _both_shapes({"result": "answered", "answer_text": answer,
                        "evidence": _evidence(version, field=field),
                        "contact": contact, "read_sentences": _sentences(answer)})

    # 4) 자료가 없다: 없다는 사실과 문의처를 준다
    answer = "공지에 안내되어 있지 않아요." + (f" 자세한 내용은 {contact}에 문의해 주세요." if contact else "")
    return _both_shapes({"result": "no_answer", "answer_text": answer, "evidence": None,
            "contact": contact, "read_sentences": _sentences(answer)})


# ── 관심 등록(북마크) [백엔드 추가] 261125 — 사용자 요청: 복지 관심 등록(WelfareInterest)과 같은 ──
# "나중에 보기" 저장 기능을 공지에도 둔다. notice_id로 두어(버전별이 아님) 새 버전이 나와도
# 저장은 유지되고, 보여줄 때는 항상 최신 버전의 제목 등을 쓴다.
class NoticeInterestOut(BaseModel):
    notice_id: uuid.UUID
    interested: bool


async def member_notice_interests(db: AsyncSession, member_id: str) -> list[tuple[NoticeInterest, Notice, NoticeVersion]]:
    """이 회원이 관심 등록한 공지, 각각 최신 버전과 함께 (my_page.py에서도 쓴다)."""
    interest_notice_ids = select(NoticeInterest.notice_id).where(NoticeInterest.member_id == uuid.UUID(member_id))
    latest_ids = (select(NoticeVersion.notice_version_id)
                  .where(NoticeVersion.notice_id.in_(interest_notice_ids))
                  .distinct(NoticeVersion.notice_id)
                  .order_by(NoticeVersion.notice_id, NoticeVersion.version_no.desc()))
    rows = (await db.execute(
        select(NoticeInterest, Notice, NoticeVersion)
        .join(Notice, Notice.notice_id == NoticeInterest.notice_id)
        .join(NoticeVersion, NoticeVersion.notice_id == Notice.notice_id)
        .where(NoticeInterest.member_id == uuid.UUID(member_id),
               NoticeVersion.notice_version_id.in_(latest_ids))
        .order_by(NoticeInterest.created_at.desc()))).all()
    return rows


@router.post("/notices/{noticeId}/interest", response_model=NoticeInterestOut,
             tags=["notice"], summary="공지 관심 등록(저장)")
async def add_notice_interest(noticeId: uuid.UUID, member: dict = Depends(require_member),
                              db: AsyncSession = Depends(get_session)):
    if await db.get(Notice, noticeId) is None:
        raise AppError("RESOURCE_NOT_FOUND", 404, "공지를 찾을 수 없음", "retry",
                       ["찾는 내용이 없어요."])
    # 이미 등록돼 있어도 같은 결과 (두 번 눌러도 안전)
    stmt = pg_insert(NoticeInterest).values(
        member_id=uuid.UUID(member["member_id"]), notice_id=noticeId)
    await db.execute(stmt.on_conflict_do_nothing(
        index_elements=["member_id", "notice_id"]))
    await db.commit()
    return NoticeInterestOut(notice_id=noticeId, interested=True)


@router.delete("/notices/{noticeId}/interest", response_model=NoticeInterestOut,
               tags=["notice"], summary="공지 관심 등록 취소")
async def remove_notice_interest(noticeId: uuid.UUID, member: dict = Depends(require_member),
                                 db: AsyncSession = Depends(get_session)):
    await db.execute(delete(NoticeInterest).where(
        NoticeInterest.member_id == uuid.UUID(member["member_id"]),
        NoticeInterest.notice_id == noticeId))
    await db.commit()
    return NoticeInterestOut(notice_id=noticeId, interested=False)
