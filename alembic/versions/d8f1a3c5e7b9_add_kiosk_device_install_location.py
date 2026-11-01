"""add kiosk_device.install_location

Revision ID: d8f1a3c5e7b9
Revises: b89a2aa118c9
Create Date: 2026-11-02

[백엔드 추가] 261102 — FE 요청: 단말 목록(GET /admin/kiosk-devices) 화면에
이름·설치 장소를 보여줄 칸이 DB에 아예 없어서 추가. 평문 문자열(암호화 불필요,
PII 아님).
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'd8f1a3c5e7b9'
down_revision: Union[str, None] = 'b89a2aa118c9'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('kiosk_device', sa.Column('install_location', sa.String(length=100), nullable=True))


def downgrade() -> None:
    op.drop_column('kiosk_device', 'install_location')
