"""add market tables

Revision ID: b7d3e5a9c1f2
Revises: a1c9d2e4f7b3
Create Date: 2026-09-24 01:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'b7d3e5a9c1f2'
down_revision: Union[str, None] = 'a1c9d2e4f7b3'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table('market_product',
        sa.Column('product_id', sa.String(30), primary_key=True),
        sa.Column('mart_id', sa.String(30), nullable=True),
        sa.Column('product_name', sa.String(200), nullable=False),
        sa.Column('spec_capacity', sa.String(60), nullable=True),
        sa.Column('spec_package', sa.String(60), nullable=True),
        sa.Column('spec_count', sa.String(60), nullable=True),
        sa.Column('spec_note', sa.String(200), nullable=True),
        sa.Column('price_hint', sa.Integer(), nullable=True),
        sa.Column('is_active', sa.Boolean(), nullable=False),
        sa.Column('updated_by_account_id', sa.String(60), nullable=True),
    )
    op.create_table('market_visit',
        sa.Column('visit_id', sa.String(30), primary_key=True),
        sa.Column('mart_id', sa.String(30), nullable=True),
        sa.Column('village_id', sa.String(60), nullable=True),
        sa.Column('visit_date', sa.Date(), nullable=False),
        sa.Column('arrival_time_text', sa.String(200), nullable=True),
        sa.Column('order_deadline_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('visit_status', sa.String(30), nullable=False),
        sa.Column('cancel_reason', sa.String(200), nullable=True),
        sa.Column('created_by_account_id', sa.String(60), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    )
    op.create_table('market_cart',
        sa.Column('cart_id', sa.String(40), primary_key=True),
        sa.Column('member_id', sa.String(64), nullable=False),
        sa.Column('visit_id', sa.String(30), nullable=True),
        sa.Column('expires_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('submitted_request_id', sa.String(40), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index('ix_market_cart_member_id', 'market_cart', ['member_id'])
    op.create_table('market_cart_item',
        sa.Column('cart_item_id', sa.String(40), primary_key=True),
        sa.Column('cart_id', sa.String(40), sa.ForeignKey('market_cart.cart_id'), nullable=False),
        sa.Column('product_id', sa.String(30), nullable=True),
        sa.Column('requested_name', sa.String(200), nullable=True),
        sa.Column('quantity', sa.Integer(), nullable=False),
        sa.Column('unit_note', sa.String(200), nullable=True),
        sa.Column('memo', sa.Text(), nullable=True),
        sa.Column('added_at', sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index('ix_market_cart_item_cart_id', 'market_cart_item', ['cart_id'])


def downgrade() -> None:
    op.drop_index('ix_market_cart_item_cart_id', table_name='market_cart_item')
    op.drop_table('market_cart_item')
    op.drop_index('ix_market_cart_member_id', table_name='market_cart')
    op.drop_table('market_cart')
    op.drop_table('market_visit')
    op.drop_table('market_product')
