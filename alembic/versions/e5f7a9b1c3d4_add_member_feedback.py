"""add member_feedback (이용 후기·건의)

[백엔드 추가] 261014 — API-HLP-09·13·14, 명세서 3.3. 모델 담당자가 추가한
member_request 노드(info_change_request/member_feedback)가 호출할 저장 테이블.

Revision ID: e5f7a9b1c3d4
Revises: d4e6f8a0b2c3
Create Date: 2026-10-14

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision: str = 'e5f7a9b1c3d4'
down_revision: Union[str, None] = 'd4e6f8a0b2c3'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'member_feedback',
        sa.Column('member_feedback_id', postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column('member_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('member.member_id'),
                  nullable=False),
        sa.Column('created_by_type', sa.String(30), nullable=False, server_default='MEMBER'),
        sa.Column('service_type', sa.String(30), nullable=False),
        sa.Column('category', sa.String(30), nullable=False),
        sa.Column('summary_text', sa.Text, nullable=False),
        sa.Column('help_request_id', sa.String(30), sa.ForeignKey('help_request.help_request_id'),
                  nullable=True),
        sa.Column('market_visit_id', sa.String(30), nullable=True),
        sa.Column('counterpart_application_id', sa.String(30), nullable=True),
        sa.Column('feedback_status', sa.String(30), nullable=False, server_default='RECEIVED'),
        sa.Column('processed_by_account_id', postgresql.UUID(as_uuid=True),
                  sa.ForeignKey('admin_account.account_id'), nullable=True),
        sa.Column('processed_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False,
                  server_default=sa.func.now()),
    )
    op.create_index('ix_member_feedback_member_id', 'member_feedback', ['member_id'])


def downgrade() -> None:
    op.drop_index('ix_member_feedback_member_id', table_name='member_feedback')
    op.drop_table('member_feedback')
