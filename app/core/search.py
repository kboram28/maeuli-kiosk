# ============================================================
# 공지·복지 글자 검색(q) 공통 함수 — pg_trgm(ILIKE) 기반
# [백엔드 추가] 261125 — AI 요청(261125 하이브리드 검색 1단계): notice.py·welfare.py에
# 똑같이 복사돼 있던 _compact·_matches_q를 여기 하나로 합치고, Python 필터링(지금까지는
# 목록을 전부 받아온 뒤 파이썬에서 한 줄씩 비교)을 SQL ILIKE 조건으로 옮긴다.
# 동작은 그대로 유지한다: 띄어쓰기는 무시하고("마을 회관" = "마을회관"), q의 단어 중
# 하나라도 대상 칸(제목·요약 등) 어딘가에 있으면 포함(OR), q가 없으면 항상 포함.
# ============================================================
from sqlalchemy import ColumnElement, func, or_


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
