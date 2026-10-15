"""add member.face_consent_at (생체정보 동의 시점 기록)

[백엔드 추가] 261014 — 모델 담당자 지적: 얼굴 등록 때 consent=true를 그 순간
검사만 하고 실제로 언제 동의했는지 기록을 남기지 않고 있었다.

Revision ID: d4e6f8a0b2c3
Revises: c3d5e7f9a1b2
Create Date: 2026-10-14

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'd4e6f8a0b2c3'
down_revision: Union[str, None] = 'c3d5e7f9a1b2'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('member', sa.Column('face_consent_at', sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    op.drop_column('member', 'face_consent_at')
