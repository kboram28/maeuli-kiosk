# ============================================================
# 공지·복지 뜻 검색(의미 검색)용 임베딩 공통 함수
# [백엔드 추가] 261125 — AI 요청(261125 하이브리드 검색 2단계). OpenAI text-embedding-3-small
# (1536차원)을 쓴다. 임베딩 생성이 실패하면(키 없음·네트워크 오류 등) None을 돌려준다 —
# 호출하는 쪽이 embedding을 null로 두고 저장은 그대로 성공시킨다. 다음에 scripts/backfill_embeddings.py를
# 돌리면 채워진다(요청서 규칙: "임베딩 생성이 실패하면 저장은 성공, embedding만 null").
# ============================================================
import asyncio
import hashlib

EMBEDDING_MODEL = "text-embedding-3-small"
SEARCH_EMBEDDING_DIM = 1536
NOTICE_BODY_MAX_LEN = 1000  # 공지 본문(original_text)은 앞 1,000자만 쓴다 (요청서 2단계)
_EMBED_TIMEOUT_SEC = 10


def notice_embedding_source(title: str | None, easy_description: str | None,
                             original_text: str | None) -> str:
    """공지 한 버전을 임베딩할 글: title + easy_description + original_text 앞 1,000자."""
    body = (original_text or "")[:NOTICE_BODY_MAX_LEN]
    return "\n".join(p for p in (title, easy_description, body) if p)


def welfare_embedding_source(title: str | None, target_summary: str | None,
                              selection_criteria: str | None) -> str:
    """복지 사업을 임베딩할 글: title + target_summary + selection_criteria."""
    return "\n".join(p for p in (title, target_summary, selection_criteria) if p)


def content_hash(text: str) -> str:
    """임베딩을 만든 글의 sha256 — 글이 그대로면 다시 만들지 않는 데 쓴다."""
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


async def embed_texts(texts: list[str]) -> list[list[float] | None]:
    """여러 글을 한 번의 OpenAI 호출로 임베딩(배치). 호출 자체가 실패하면 전부 None —
    부분 실패를 구분하지 않는다(다음 채우기 스크립트 실행에서 다시 시도된다). 빈 글은 None."""
    indexed = [(i, t) for i, t in enumerate(texts) if t and t.strip()]
    result: list[list[float] | None] = [None] * len(texts)
    if not indexed:
        return result
    try:
        from openai import AsyncOpenAI

        client = AsyncOpenAI()
        resp = await asyncio.wait_for(
            client.embeddings.create(model=EMBEDDING_MODEL, input=[t for _, t in indexed]),
            timeout=_EMBED_TIMEOUT_SEC,
        )
        for (i, _), item in zip(indexed, resp.data):
            result[i] = item.embedding
    except Exception as exc:
        print(f"[embeddings] embed_failed count={len(indexed)} error={exc}", flush=True)
    return result


async def embed_text(text: str) -> list[float] | None:
    """글 하나를 임베딩(embed_texts의 단건 편의 함수). 여러 건을 한꺼번에 만들 때는
    embed_texts_batched를 쓴다 — 하나씩 부르면 호출마다 왕복 시간이 들어 수백 건이면 느려진다."""
    return (await embed_texts([text]))[0]


async def embed_texts_batched(texts: list[str], batch_size: int = 100) -> list[list[float] | None]:
    """texts를 batch_size만큼씩 묶어서 embed_texts를 호출(요청서 2단계: "100건씩 묶어서 한 번에
    호출"). 한 묶음 호출이 실패해도 그 묶음만 전부 None이고 나머지 묶음은 계속 진행한다."""
    result: list[list[float] | None] = []
    for i in range(0, len(texts), batch_size):
        result += await embed_texts(texts[i:i + batch_size])
    return result
