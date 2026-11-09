"""add market_visit.pickup_place

Revision ID: d7f9b1c3e5a7
Revises: c6e8a0b2d4f6
Create Date: 2026-11-09

[백엔드 추가] 261109 — FE 요청(신청내역 받는 곳 칸): market_visit에 pickup_place(받는 곳) 칸을
추가한다. arrival_time_text(시간 문구)와 분리해서, 신청내역 맨 위 줄이 한 줄에 안 들어가던
문제를 해결한다. 비어도 되는 칸이라 기존 행은 전부 NULL로 남는다(데이터 손실 없음).
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'd7f9b1c3e5a7'
down_revision: Union[str, None] = 'c6e8a0b2d4f6'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('market_visit', sa.Column('pickup_place', sa.String(length=100), nullable=True))


def downgrade() -> None:
    op.drop_column('market_visit', 'pickup_place')
