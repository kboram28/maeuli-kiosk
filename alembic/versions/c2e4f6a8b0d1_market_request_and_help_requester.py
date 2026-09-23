"""market request tables and help_request.requester_member_id

Revision ID: c2e4f6a8b0d1
Revises: b7d3e5a9c1f2
Create Date: 2026-09-24 02:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'c2e4f6a8b0d1'
down_revision: Union[str, None] = 'b7d3e5a9c1f2'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('help_request',
                  sa.Column('requester_member_id', sa.String(64), nullable=True))
    op.create_table('market_request',
        sa.Column('request_id', sa.String(40), primary_key=True),
        sa.Column('member_id', sa.String(64), nullable=False),
        sa.Column('visit_id', sa.String(30), nullable=True),
        sa.Column('cart_id', sa.String(40), nullable=False, unique=True),
        sa.Column('request_status', sa.String(30), nullable=False),
        sa.Column('submitted_at', sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index('ix_market_request_member_id', 'market_request', ['member_id'])
    op.create_table('market_request_item',
        sa.Column('request_item_id', sa.String(40), primary_key=True),
        sa.Column('request_id', sa.String(40),
                  sa.ForeignKey('market_request.request_id'), nullable=False),
        sa.Column('product_id', sa.String(30), nullable=True),
        sa.Column('product_name', sa.String(200), nullable=True),
        sa.Column('requested_name', sa.String(200), nullable=True),
        sa.Column('quantity', sa.Integer(), nullable=False),
        sa.Column('unit_note', sa.String(200), nullable=True),
        sa.Column('memo', sa.Text(), nullable=True),
        sa.Column('unit_price_hint', sa.Integer(), nullable=True),
    )
    op.create_index('ix_market_request_item_request_id', 'market_request_item', ['request_id'])


def downgrade() -> None:
    op.drop_index('ix_market_request_item_request_id', table_name='market_request_item')
    op.drop_table('market_request_item')
    op.drop_index('ix_market_request_member_id', table_name='market_request')
    op.drop_table('market_request')
    op.drop_column('help_request', 'requester_member_id')
