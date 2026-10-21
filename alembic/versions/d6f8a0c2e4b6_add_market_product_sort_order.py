"""add market_product.sort_order (진열 순서, 데이터 담당자 요청)

Revision ID: d6f8a0c2e4b6
Revises: c5e7f9b1d3a5
Create Date: 2026-10-21
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'd6f8a0c2e4b6'
down_revision: Union[str, None] = 'c5e7f9b1d3a5'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('market_product', sa.Column('sort_order', sa.Integer(), nullable=True))


def downgrade() -> None:
    op.drop_column('market_product', 'sort_order')
