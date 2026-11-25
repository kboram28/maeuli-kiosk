"""enable pg_trgm extension for notice/welfare text search

Revision ID: e6a8c0d2f4b7
Revises: c3f5a7b9d1e3
Create Date: 2026-11-25

[백엔드 추가] 261125 — AI 요청(하이브리드 검색 1단계): 공지·복지 목록의 q(검색어) 필터를
Python(_matches_q)에서 SQL(ILIKE)로 옮기기 위해 pg_trgm을 켠다. 지금은 GIN 인덱스는
안 만든다(300여 건은 인덱스 없이도 빠르고, 한글 2글자 검색어는 trigram 인덱스를 못 탄다).
"""
from typing import Sequence, Union

from alembic import op

revision: str = 'e6a8c0d2f4b7'
down_revision: Union[str, None] = 'c3f5a7b9d1e3'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute('CREATE EXTENSION IF NOT EXISTS pg_trgm')


def downgrade() -> None:
    op.execute('DROP EXTENSION IF EXISTS pg_trgm')
