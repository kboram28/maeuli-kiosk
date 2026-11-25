"""임베딩 채우기 — 하이브리드 검색(pgvector) 2단계. AI 요청 261125.

이미 있는 공지·복지 중 embedding이 없는(컬럼을 막 추가했을 때, 또는 전에 생성이
실패했을 때) 행이나, 내용이 바뀌어 저장된 embedding_hash가 지금 글과 다른 행을 채운다.
여러 번 돌려도 결과가 같다(이미 맞으면 OpenAI를 다시 안 부른다). 100건씩 묶어서 호출한다.

실행: docker compose exec api python -m scripts.backfill_embeddings
"""
import asyncio

from sqlalchemy import select

from app.core.db import SessionLocal, engine
from app.core.embeddings import content_hash, embed_texts_batched, notice_embedding_source, welfare_embedding_source
from app.models.mvp import NoticeVersion, WelfareProgram


def _pending(rows, source_of):
    """embedding이 없거나(최초) 지금 글의 해시와 저장된 embedding_hash가 다른 행만."""
    out = []
    for row in rows:
        text = source_of(row)
        if text and (row.embedding is None or row.embedding_hash != content_hash(text)):
            out.append((row, text))
    return out


async def _fill(pending: list[tuple[object, str]]) -> int:
    embeddings = await embed_texts_batched([text for _, text in pending])
    filled = 0
    for (row, text), embedding in zip(pending, embeddings):
        if embedding is not None:
            row.embedding = embedding
            row.embedding_hash = content_hash(text)
            filled += 1
    return filled


async def main() -> None:
    async with SessionLocal() as s:
        notice_versions = (await s.execute(select(NoticeVersion))).scalars().all()
        notice_pending = _pending(
            notice_versions,
            lambda v: notice_embedding_source(v.title, v.easy_description, v.original_text))
        notice_filled = await _fill(notice_pending)

        welfare_programs = (await s.execute(select(WelfareProgram))).scalars().all()
        welfare_pending = _pending(
            welfare_programs,
            lambda p: welfare_embedding_source(p.title, p.target_summary, p.selection_criteria))
        welfare_filled = await _fill(welfare_pending)

        await s.commit()
        print(f"[embeddings] backfill_done notice_pending={len(notice_pending)} notice_filled={notice_filled} "
              f"welfare_pending={len(welfare_pending)} welfare_filled={welfare_filled}", flush=True)
    await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
