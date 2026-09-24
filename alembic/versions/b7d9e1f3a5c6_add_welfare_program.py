"""add welfare_program table

Revision ID: b7d9e1f3a5c6
Revises: a6c8d0e2f4b5
Create Date: 2026-09-24 07:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'b7d9e1f3a5c6'
down_revision: Union[str, None] = 'a6c8d0e2f4b5'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table('welfare_program',
        sa.Column('program_id', sa.String(40), primary_key=True),
        sa.Column('title', sa.String(300), nullable=False),
        sa.Column('target_summary', sa.Text(), nullable=True),
        sa.Column('how_to_apply', sa.Text(), nullable=True),
        sa.Column('application_start', sa.Date(), nullable=True),
        sa.Column('application_end', sa.Date(), nullable=True),
        sa.Column('contact_org', sa.String(120), nullable=True),
        sa.Column('contact_phone', sa.String(60), nullable=True),
        sa.Column('contact_place', sa.String(200), nullable=True),
        sa.Column('as_of', sa.DateTime(timezone=True), nullable=False),
        sa.Column('is_virtual', sa.Boolean(), nullable=False, server_default=sa.true()),
    )


def downgrade() -> None:
    op.drop_table('welfare_program')
