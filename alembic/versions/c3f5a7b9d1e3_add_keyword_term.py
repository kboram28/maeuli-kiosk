"""add keyword_term (AI 키워드 사전 DB화)

[백엔드 추가] 261123 — app/ai/keywords.py에 하드코딩돼 있던 사전(DOMAIN_WORDS·
NOTICE_CATEGORY_WORDS·PRODUCT_WORDS·PLACE_WORDS·DATE_WORDS·TIME_WORDS·TASK_WORDS)을
DB로 옮긴다. AI 요청: supervisor에 붙일 노드가 이 표로 말을 먼저 알아들어 LLM 호출을
줄인다. 초기 값은 scripts/seed_keyword_terms.py로 넣는다(기존 사전과 똑같이).

Revision ID: c3f5a7b9d1e3
Revises: f3a8c1d6b4e2
Create Date: 2026-11-23

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision: str = 'c3f5a7b9d1e3'
down_revision: Union[str, None] = 'f3a8c1d6b4e2'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'keyword_term',
        sa.Column('term_id', postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column('term_type', sa.String(20), nullable=False),
        sa.Column('surface', sa.String(60), nullable=False),
        sa.Column('canonical', sa.String(60), nullable=True),
        sa.Column('domain', sa.String(20), nullable=True),
        sa.Column('is_active', sa.Boolean, nullable=False, server_default=sa.true()),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False,
                  server_default=sa.func.now()),
        sa.UniqueConstraint('term_type', 'surface', name='uq_keyword_term_type_surface'),
    )
    op.create_index('ix_keyword_term_is_active', 'keyword_term', ['is_active'])


def downgrade() -> None:
    op.drop_index('ix_keyword_term_is_active', table_name='keyword_term')
    op.drop_table('keyword_term')
