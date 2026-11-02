"""add notice.external_id

Revision ID: b5d7f9a1c3e5
Revises: a1c3e5f7b9d2
Create Date: 2026-11-02

[백엔드 추가] 261102 — BE-054: 실제 공지 수집을 다시 돌려도 같은 공지를 또 만들지 않게,
원본 사이트 글 ID를 저장할 칸을 둔다. 목데이터 공지는 null로 둔다.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'b5d7f9a1c3e5'
down_revision: Union[str, None] = 'a1c3e5f7b9d2'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('notice', sa.Column('external_id', sa.String(length=120), nullable=True))
    op.create_unique_constraint('uq_notice_external_id', 'notice', ['external_id'])


def downgrade() -> None:
    op.drop_constraint('uq_notice_external_id', 'notice', type_='unique')
    op.drop_column('notice', 'external_id')
