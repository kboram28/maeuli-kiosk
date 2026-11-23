"""AI 키워드 사전(keyword_term) 시드 — app/ai/keywords.py에 하드코딩돼 있던 사전
(DOMAIN_WORDS·NOTICE_CATEGORY_WORDS·PRODUCT_WORDS·PLACE_WORDS·DATE_WORDS·TIME_WORDS·
TASK_WORDS)을 그대로 DB에 넣는다. [백엔드 추가] 261123 — AI 요청(supervisor 노드가
이 표로 먼저 알아듣고 LLM 호출을 줄임).

TASK_WORDS는 "심기": r"심기|심어|심을|심는|모종|파종|씨 뿌리" 처럼 한 할 일에 여러 표현이
regex 로 묶여 있던 것을 표현 하나당 한 행(surface=그 표현, canonical=할 일 이름)으로 푼다.

여러 번 실행해도 같은 결과(표현+종류가 같으면 canonical·domain만 덮어쓴다).
실행: docker compose exec api python -m scripts.seed_keyword_terms
     (시험 서버) docker compose -f docker-compose.test.yml exec api-test python -m scripts.seed_keyword_terms
"""
import asyncio
import re
import uuid

from sqlalchemy.dialects.postgresql import insert as pg_insert

from app.ai.keywords import (
    DATE_WORDS, DOMAIN_WORDS, NOTICE_CATEGORY_WORDS, PLACE_WORDS, PRODUCT_WORDS, TASK_WORDS, TIME_WORDS,
)
from app.core.db import SessionLocal
from app.models.mvp import KeywordTerm


def _task_surfaces() -> list[tuple[str, str]]:  # [(surface, canonical), ...] — regex 를 표현 단위로 푼다
    rows = []
    for label, pattern in TASK_WORDS.items():
        for part in pattern.split("|"):
            surface = re.sub(r"\\s\*", "", part)  # "씨\s*뿌리" -> "씨뿌리" (다른 사전과 같이 띄어쓰기 뺀 모양으로 저장)
            rows.append((surface, label))
    return rows


# (term_type, [(surface, canonical|None), ...], domain)
TABLES: list[tuple[str, list[tuple[str, str | None]], str | None]] = [
    ("domain", list(DOMAIN_WORDS.items()), None),
    ("notice_category", list(NOTICE_CATEGORY_WORDS.items()), "NOTICE"),
    ("entity", [(w, None) for w in PRODUCT_WORDS], "MARKET"),
    ("place", [(w, None) for w in PLACE_WORDS], "PUMASI"),
    ("date_range", [(w, None) for w in DATE_WORDS], None),
    ("time", [(w, None) for w in TIME_WORDS], None),
    ("task", _task_surfaces(), "PUMASI"),
]


async def main() -> None:
    async with SessionLocal() as s:
        count = 0
        for term_type, pairs, domain in TABLES:
            for surface, canonical in pairs:
                stmt = pg_insert(KeywordTerm).values(
                    term_id=uuid.uuid4(), term_type=term_type, surface=surface,
                    canonical=canonical, domain=domain, is_active=True,
                ).on_conflict_do_update(
                    index_elements=["term_type", "surface"],
                    set_={"canonical": canonical, "domain": domain, "is_active": True},
                )
                await s.execute(stmt)
                count += 1
        await s.commit()
        print(f"keyword_term {count}건 시드 완료 ({len(TABLES)}개 종류)")


if __name__ == "__main__":
    asyncio.run(main())
