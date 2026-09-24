"""spec v15: help_request place_detail/other_notes/completed_at, market_visit.mart_name

Revision ID: d3f5a7b9c1e2
Revises: c2e4f6a8b0d1
Create Date: 2026-09-24 03:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'd3f5a7b9c1e2'
down_revision: Union[str, None] = 'c2e4f6a8b0d1'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('help_request', sa.Column('place_detail', sa.String(200), nullable=True))
    op.add_column('help_request', sa.Column('other_notes', sa.Text(), nullable=True))
    op.add_column('help_request', sa.Column('completed_at', sa.DateTime(timezone=True), nullable=True))
    op.add_column('market_visit', sa.Column('mart_name', sa.String(100), nullable=True))


def downgrade() -> None:
    op.drop_column('market_visit', 'mart_name')
    op.drop_column('help_request', 'completed_at')
    op.drop_column('help_request', 'other_notes')
    op.drop_column('help_request', 'place_detail')
