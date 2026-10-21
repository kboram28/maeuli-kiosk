"""add member.phone (encrypted, for kiosk self-registration)

Revision ID: c5e7f9b1d3a5
Revises: b4d6f8a0c2e4
Create Date: 2026-10-20

[백엔드 추가] 261020 — 키오스크 셀프 등록(app/api/member_registration.py)에서
연락처를 받기 위해 추가. name과 같은 방식(app.core.crypto)으로 암호화 저장.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'c5e7f9b1d3a5'
down_revision: Union[str, None] = 'b4d6f8a0c2e4'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('member', sa.Column('phone', sa.LargeBinary(), nullable=True))


def downgrade() -> None:
    op.drop_column('member', 'phone')
