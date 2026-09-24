"""spec v15: market_product extra fields, market_request_item status/version/mart_note

Revision ID: e4a6b8c0d2f3
Revises: d3f5a7b9c1e2
Create Date: 2026-09-24 04:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'e4a6b8c0d2f3'
down_revision: Union[str, None] = 'd3f5a7b9c1e2'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('market_product', sa.Column('category', sa.String(60), nullable=True))
    op.add_column('market_product', sa.Column('image_key', sa.String(60), nullable=True))
    op.add_column('market_product', sa.Column('expected_price_as_of', sa.DateTime(timezone=True), nullable=True))
    op.add_column('market_product', sa.Column('is_virtual', sa.Boolean(), nullable=False, server_default=sa.true()))
    op.add_column('market_request_item', sa.Column('item_status', sa.String(30), nullable=False, server_default='REQUESTED'))
    op.add_column('market_request_item', sa.Column('item_version', sa.Integer(), nullable=False, server_default='1'))
    op.add_column('market_request_item', sa.Column('mart_note', sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column('market_request_item', 'mart_note')
    op.drop_column('market_request_item', 'item_version')
    op.drop_column('market_request_item', 'item_status')
    op.drop_column('market_product', 'is_virtual')
    op.drop_column('market_product', 'expected_price_as_of')
    op.drop_column('market_product', 'image_key')
    op.drop_column('market_product', 'category')
