# ============================================================
# [백엔드 추가] 261123 — AI 키워드 사전 조회 API
#   GET /api/keyword-terms   AI가 쓰는 단어 사전 전체(활성만)
#
# app/ai/keywords.py에 하드코딩돼 있던 DOMAIN_WORDS·PRODUCT_WORDS 등을 DB(keyword_term)로
# 옮긴 것을 AI 쪽(새 supervisor 노드)이 읽어 가는 자리. 회원·세션과 상관없는 고정 참고
# 자료라 단말 키(X-Kiosk-Key)만 확인하고, 세션은 요구하지 않는다 — AI 쪽이 캐시를 주기적으로
# 새로고침할 때도 세션 없이 부를 수 있게.
# ============================================================
from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_session
from app.core.kiosk import get_device
from app.models.mvp import KeywordTerm

router = APIRouter(tags=["keyword-terms"])


class KeywordTermOut(BaseModel):
    term_type: str
    surface: str
    canonical: str | None
    domain: str | None


class KeywordTermListOut(BaseModel):
    items: list[KeywordTermOut]


@router.get("/keyword-terms", response_model=KeywordTermListOut,
            tags=["keyword-terms"], summary="AI 키워드 사전 전체(활성만)")
async def get_keyword_terms(
    device=Depends(get_device),
    db: AsyncSession = Depends(get_session),
):
    rows = (await db.execute(
        select(KeywordTerm).where(KeywordTerm.is_active.is_(True))
    )).scalars().all()
    return KeywordTermListOut(items=[
        KeywordTermOut(term_type=r.term_type, surface=r.surface, canonical=r.canonical, domain=r.domain)
        for r in rows
    ])
