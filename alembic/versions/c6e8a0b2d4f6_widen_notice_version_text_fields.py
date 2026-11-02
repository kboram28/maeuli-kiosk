"""widen notice_version short text fields to Text

Revision ID: c6e8a0b2d4f6
Revises: b5d7f9a1c3e5
Create Date: 2026-11-02

[백엔드 수정] 261102 — BE-054 실제 공지 수집 중 발견: 목데이터는 짧았지만 실제 공지는
운영일정·신청방법 등이 여러 줄짜리 문장이라 String(100~200)을 바로 넘었다. Text로 넓힘.
기존 값은 그대로 유지된다(더 넓은 타입으로 바꾸는 것만이라 데이터 손실 없음).
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'c6e8a0b2d4f6'
down_revision: Union[str, None] = 'b5d7f9a1c3e5'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

WIDENED_COLUMNS = ("event_date", "event_place", "application_deadline", "cost", "contact", "operating_hours")


def upgrade() -> None:
    for col in WIDENED_COLUMNS:
        op.alter_column('notice_version', col, type_=sa.Text(), existing_nullable=True)


def downgrade() -> None:
    op.alter_column('notice_version', 'event_date', type_=sa.String(length=100), existing_nullable=True)
    op.alter_column('notice_version', 'event_place', type_=sa.String(length=200), existing_nullable=True)
    op.alter_column('notice_version', 'application_deadline', type_=sa.String(length=100), existing_nullable=True)
    op.alter_column('notice_version', 'cost', type_=sa.String(length=200), existing_nullable=True)
    op.alter_column('notice_version', 'contact', type_=sa.String(length=200), existing_nullable=True)
    op.alter_column('notice_version', 'operating_hours', type_=sa.String(length=200), existing_nullable=True)
