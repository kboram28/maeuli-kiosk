"""add welfare_interest (주민의 복지 정보 관심 등록)

[백엔드 추가] 261013 — 복지는 신청 상태를 추적하지 않아서(주민이 기관에 직접
신청) 마이페이지에 보여줄 "신청 현황"이 없다. 대신 관심 등록(북마크)만 둔다.

Revision ID: c3d5e7f9a1b2
Revises: b2c4d6e8f0a1
Create Date: 2026-10-13

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision: str = 'c3d5e7f9a1b2'
down_revision: Union[str, None] = 'b2c4d6e8f0a1'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'welfare_interest',
        sa.Column('member_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('member.member_id'),
                  primary_key=True),
        sa.Column('program_id', sa.String(40), sa.ForeignKey('welfare_program.program_id'),
                  primary_key=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False,
                  server_default=sa.func.now()),
    )


def downgrade() -> None:
    op.drop_table('welfare_interest')
