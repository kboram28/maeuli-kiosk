"""add welfare_program.status

Revision ID: 5517d8e51009
Revises: d7f9b1c3e5a7
Create Date: 2026-11-10

[백엔드 추가] 261110 — 신청 기간이 오래 지난 복지 혜택을 지우지 않고 ARCHIVED 상태로만
분리해서 목록·화면에서 완전히 빠지게 한다(scripts/archive_old_content.py). 기존 행은
전부 ACTIVE로 남는다(데이터 손실 없음).
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = '5517d8e51009'
down_revision: Union[str, None] = 'd7f9b1c3e5a7'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('welfare_program', sa.Column(
        'status', sa.String(length=20), nullable=False, server_default='ACTIVE'))


def downgrade() -> None:
    op.drop_column('welfare_program', 'status')
