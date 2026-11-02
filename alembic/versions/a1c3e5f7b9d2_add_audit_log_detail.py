"""add audit_log.detail

Revision ID: a1c3e5f7b9d2
Revises: d8f1a3c5e7b9
Create Date: 2026-11-02

[백엔드 추가] 261102 — PM 결정: 주민이 스스로 고친 값(소득·가구 등)의 "이전 값 → 새 값"을
담당자가 나중에 확인할 수 있게 audit_log에 남긴다. 기존 이용 기록에는 없던 내용이라
nullable로 추가.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'a1c3e5f7b9d2'
down_revision: Union[str, None] = 'd8f1a3c5e7b9'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('audit_log', sa.Column('detail', sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column('audit_log', 'detail')
