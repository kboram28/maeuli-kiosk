"""add equipment_site/equipment_model/equipment_request + admin_account.equipment_site_id

PRD MA-FR-208 (4.2 농기계 최소). API 명세서 v15.3은 범위 밖으로 뺐지만 PRD는
Must/G3 최소 요구로 유지 — 범위 충돌을 "진행"으로 결정하고 추가한다.

Revision ID: b2c4d6e8f0a1
Revises: a91fee0fa363
Create Date: 2026-10-12

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'b2c4d6e8f0a1'
down_revision: Union[str, None] = 'a91fee0fa363'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'equipment_site',
        sa.Column('site_id', sa.String(30), primary_key=True),
        sa.Column('site_name', sa.String(100), nullable=False),
        sa.Column('contact', sa.String(100), nullable=True),
        sa.Column('is_active', sa.Boolean, nullable=False, server_default=sa.true()),
    )
    op.create_table(
        'equipment_model',
        sa.Column('model_id', sa.String(30), primary_key=True),
        sa.Column('site_id', sa.String(30), sa.ForeignKey('equipment_site.site_id'), nullable=False),
        sa.Column('model_name', sa.String(100), nullable=False),
        sa.Column('owned_count', sa.Integer, nullable=False),
        sa.Column('is_active', sa.Boolean, nullable=False, server_default=sa.true()),
    )
    op.create_table(
        'equipment_request',
        sa.Column('request_id', sa.String(40), primary_key=True),
        sa.Column('member_id', sa.String(64), nullable=False, index=True),
        sa.Column('site_id', sa.String(30), sa.ForeignKey('equipment_site.site_id'), nullable=False),
        sa.Column('model_id', sa.String(30), sa.ForeignKey('equipment_model.model_id'), nullable=False),
        sa.Column('desired_date', sa.Date, nullable=False),
        sa.Column('desired_time_text', sa.String(100), nullable=True),
        sa.Column('note', sa.Text, nullable=True),
        sa.Column('status', sa.String(30), nullable=False, server_default='PENDING'),
        sa.Column('reply_reason', sa.Text, nullable=True),
        sa.Column('reply_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('replied_by_account_id', sa.String(60), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    )
    op.add_column('admin_account', sa.Column('equipment_site_id', sa.String(30), nullable=True))


def downgrade() -> None:
    op.drop_column('admin_account', 'equipment_site_id')
    op.drop_table('equipment_request')
    op.drop_table('equipment_model')
    op.drop_table('equipment_site')
