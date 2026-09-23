"""add help application table

Revision ID: a1c9d2e4f7b3
Revises: e5e41dcfba48
Create Date: 2026-09-24 00:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'a1c9d2e4f7b3'
down_revision: Union[str, None] = 'e5e41dcfba48'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table('help_application',
    sa.Column('application_id', sa.String(length=30), nullable=False),
    sa.Column('help_request_id', sa.String(length=30), nullable=False),
    sa.Column('applicant_member_id', sa.String(length=64), nullable=False),
    sa.Column('applied_request_version', sa.Integer(), nullable=False),
    sa.Column('application_status', sa.String(length=30), nullable=False),
    sa.Column('note', sa.Text(), nullable=True),
    sa.Column('replaced_application_id', sa.String(length=30), nullable=True),
    sa.Column('cancelled_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('applied_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['help_request_id'], ['help_request.help_request_id']),
    sa.PrimaryKeyConstraint('application_id')
    )
    op.create_index(op.f('ix_help_application_applicant_member_id'),
                    'help_application', ['applicant_member_id'], unique=False)


def downgrade() -> None:
    op.drop_index(op.f('ix_help_application_applicant_member_id'), table_name='help_application')
    op.drop_table('help_application')
