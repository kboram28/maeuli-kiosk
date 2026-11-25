"""add notice_interest (주민의 공지 관심 등록)

[백엔드 추가] 261125 — 사용자 요청: 공지도 복지(welfare_interest)와 같은 "나중에 보기"
저장(북마크) 기능이 필요함. notice_id로 두어(버전별이 아님) 공지가 새 버전으로 바뀌어도
저장은 유지된다.

Revision ID: a1b3c5d7e9f1
Revises: f7b9d1e3a5c7
Create Date: 2026-11-25

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision: str = 'a1b3c5d7e9f1'
down_revision: Union[str, None] = 'f7b9d1e3a5c7'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'notice_interest',
        sa.Column('member_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('member.member_id'),
                  primary_key=True),
        sa.Column('notice_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('notice.notice_id'),
                  primary_key=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False,
                  server_default=sa.func.now()),
    )


def downgrade() -> None:
    op.drop_table('notice_interest')
