"""add embedding/embedding_hash to notice_version and welfare_program

Revision ID: f7b9d1e3a5c7
Revises: e6a8c0d2f4b7
Create Date: 2026-11-25

[백엔드 추가] 261125 — AI 요청(하이브리드 검색 2단계): 뜻 검색(의미 검색, pgvector)용 컬럼.
vector 확장은 10/12(a91fee0fa363)에 이미 켜져 있어 CREATE EXTENSION은 다시 안 한다.
HNSW·IVFFlat 인덱스는 안 만든다(300여 건은 전부 비교해도 빠르다 — 수천 건이 되면 만든다).
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from pgvector.sqlalchemy import Vector

revision: str = 'f7b9d1e3a5c7'
down_revision: Union[str, None] = 'e6a8c0d2f4b7'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

SEARCH_EMBEDDING_DIM = 1536


def upgrade() -> None:
    op.add_column('notice_version', sa.Column('embedding', Vector(SEARCH_EMBEDDING_DIM), nullable=True))
    op.add_column('notice_version', sa.Column('embedding_hash', sa.String(64), nullable=True))
    op.add_column('welfare_program', sa.Column('embedding', Vector(SEARCH_EMBEDDING_DIM), nullable=True))
    op.add_column('welfare_program', sa.Column('embedding_hash', sa.String(64), nullable=True))


def downgrade() -> None:
    op.drop_column('welfare_program', 'embedding_hash')
    op.drop_column('welfare_program', 'embedding')
    op.drop_column('notice_version', 'embedding_hash')
    op.drop_column('notice_version', 'embedding')
