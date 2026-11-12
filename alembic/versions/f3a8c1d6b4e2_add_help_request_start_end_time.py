"""add help_request.start_time, end_time

Revision ID: f3a8c1d6b4e2
Revises: 5517d8e51009
Create Date: 2026-11-12

[백엔드 추가] 261112 — Front 재요청(v4): 품앗이 모집에 시작·끝 시간 칸 추가.
비어도 됨(nullable) — 옛 모집 글은 이 칸 없이 time_slot(오전/오후/종일)만 있다.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'f3a8c1d6b4e2'
down_revision: Union[str, None] = '5517d8e51009'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('help_request', sa.Column('start_time', sa.Time(), nullable=True))
    op.add_column('help_request', sa.Column('end_time', sa.Time(), nullable=True))


def downgrade() -> None:
    op.drop_column('help_request', 'end_time')
    op.drop_column('help_request', 'start_time')
