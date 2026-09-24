"""help_request village_id/updated_at, help_request_event table

Revision ID: c8e0f2a4b6d7
Revises: b7d9e1f3a5c6
Create Date: 2026-09-24 08:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'c8e0f2a4b6d7'
down_revision: Union[str, None] = 'b7d9e1f3a5c6'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('help_request', sa.Column('village_id', sa.String(60), nullable=True))
    op.add_column('help_request', sa.Column('updated_at', sa.DateTime(timezone=True), nullable=True))
    op.create_index('ix_help_request_village_id', 'help_request', ['village_id'])
    op.create_table('help_request_event',
        sa.Column('event_id', sa.String(40), primary_key=True),
        sa.Column('help_request_id', sa.String(30),
                  sa.ForeignKey('help_request.help_request_id'), nullable=False),
        sa.Column('occurred_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('change_type', sa.String(40), nullable=False),
        sa.Column('changed_by_member_id', sa.String(64), nullable=True),
        sa.Column('reason', sa.Text(), nullable=True),
        sa.Column('detail', sa.Text(), nullable=True),
    )
    op.create_index('ix_help_request_event_help_request_id', 'help_request_event', ['help_request_id'])


def downgrade() -> None:
    op.drop_index('ix_help_request_event_help_request_id', table_name='help_request_event')
    op.drop_table('help_request_event')
    op.drop_index('ix_help_request_village_id', table_name='help_request')
    op.drop_column('help_request', 'updated_at')
    op.drop_column('help_request', 'village_id')
