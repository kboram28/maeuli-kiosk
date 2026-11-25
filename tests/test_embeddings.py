"""하이브리드 검색 2단계 — 임베딩 공통 함수(app/core/embeddings.py) 확인.
[백엔드 추가] 261125 — AI 요청(261125 하이브리드 검색 2단계). 실제 OpenAI 호출(embed_texts의
성공 경로)은 키가 없는 CI에서도 안전해야 하므로 여기서는 테스트하지 않는다 — 결정적인
글 만들기·해시·빈 글 처리(네트워크를 타지 않는 부분)만 확인한다."""
import asyncio

from app.core.embeddings import content_hash, embed_texts, notice_embedding_source, welfare_embedding_source


def test_notice_embedding_source_joins_title_summary_and_truncated_body():
    long_body = "가" * 1500
    source = notice_embedding_source("제목", "쉬운 설명", long_body)
    assert source == f"제목\n쉬운 설명\n{'가' * 1000}"  # 본문은 앞 1,000자만


def test_notice_embedding_source_skips_missing_parts():
    assert notice_embedding_source("제목", None, None) == "제목"
    assert notice_embedding_source("제목", "", "") == "제목"


def test_welfare_embedding_source_joins_non_empty_parts():
    assert welfare_embedding_source("제목", "대상", "기준") == "제목\n대상\n기준"
    assert welfare_embedding_source("제목", None, None) == "제목"


def test_content_hash_is_deterministic_and_sensitive_to_change():
    h1 = content_hash("같은 글")
    h2 = content_hash("같은 글")
    h3 = content_hash("다른 글")
    assert h1 == h2 and len(h1) == 64  # sha256 hex
    assert h1 != h3


def test_embed_texts_skips_blank_entries_without_calling_openai():
    # 빈 글·공백만 있는 글은 네트워크를 타지 않고 바로 None — 키가 없어도(CI) 안전해야 한다
    result = asyncio.run(embed_texts(["", "   ", None]))
    assert result == [None, None, None]


def test_embed_texts_empty_list_returns_empty_list():
    assert asyncio.run(embed_texts([])) == []
