# ============================================================
# 공지·복지 검색 공통 함수 — 1단계(pg_trgm 글자검색) + 3단계(뜻 검색) 기준값·sq 임베딩
# [백엔드 추가] 261125 — AI 요청(261125 하이브리드 검색 1단계): notice.py·welfare.py에
# 똑같이 복사돼 있던 _compact·_matches_q를 여기 하나로 합치고, Python 필터링(지금까지는
# 목록을 전부 받아온 뒤 파이썬에서 한 줄씩 비교)을 SQL ILIKE 조건으로 옮긴다.
# 동작은 그대로 유지한다: 띄어쓰기는 무시하고("마을 회관" = "마을회관"), q의 단어 중
# 하나라도 대상 칸(제목·요약 등) 어딘가에 있으면 포함(OR), q가 없으면 항상 포함.
# ============================================================
import asyncio

from sqlalchemy import ColumnElement, func, or_

from app.core.embeddings import embed_text

# [백엔드 추가] 261125 — AI 요청(하이브리드 검색 3단계). 상수 하나로 둬서 바꾸기 쉽게 한다 —
# 평가 문장으로 맞출 예정(요청서: AI·BE 12/4~5). 코사인 거리라 0에 가까울수록 더 비슷하다.
SEMANTIC_TOP_K = 5
SEMANTIC_MAX_DISTANCE = 0.6
SQ_EMBED_TIMEOUT_SEC = 3  # 이보다 오래 걸리면 글자검색 결과만 돌려준다 (500 내지 않음, 요청서 3단계)


def search_terms(q: list[str] | None) -> list[str]:
    """q에서 빈 문자열을 뺀 실제 검색어 목록."""
    return [t for t in (q or []) if t and t.strip()]


def _compact_py(text: str) -> str:
    return "".join((text or "").split())


def _escape_ilike(text: str) -> str:  # ILIKE 와일드카드(%, _)를 검색어 안의 글자 그대로 취급
    return text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def q_match_clause(terms: list[str], *columns: ColumnElement) -> ColumnElement | None:
    """terms 중 하나라도 columns(제목·요약 등)를 합친 글 어딘가에 있으면 True인 SQL 조건.
    terms가 비어 있으면 None(= 조건 없음, 호출하는 쪽에서 where에 추가하지 않음)."""
    if not terms:
        return None
    haystack = func.replace(func.concat(*(func.coalesce(c, "") for c in columns)), " ", "")
    return or_(*(haystack.ilike(f"%{_escape_ilike(_compact_py(term))}%", escape="\\") for term in terms))


def matched_terms_count(terms: list[str], *texts: str | None) -> int:
    """terms 중 texts(제목·요약 등)를 합친 글에 몇 개가 들어 있는지(0~len(terms)). q가 없으면 0.
    [백엔드 추가] 261125 — AI 요청(하이브리드 검색 1단계, 선택 항목): "맞은 검색어가 많은 순서로
    세워 주세요" — 항목마다 이 값을 붙이고(matched_terms), 그 값으로 다시 정렬한다(파이썬에서,
    q_match_clause와 같은 공백 무시 비교)."""
    if not terms:
        return 0
    haystack = _compact_py(" ".join(t for t in texts if t))
    return sum(1 for term in terms if _compact_py(term) in haystack)


async def embed_sq(sq: str | None) -> list[float] | None:
    """사용자가 말한 문장(sq) 그대로를 임베딩. 비어 있거나, 느리거나(SQ_EMBED_TIMEOUT_SEC)
    실패하면 None — 호출하는 쪽이 글자검색 결과만 쓰게 한다."""
    if not sq or not sq.strip():
        return None
    try:
        return await asyncio.wait_for(embed_text(sq), timeout=SQ_EMBED_TIMEOUT_SEC)
    except Exception:
        return None
