"""add welfare program real data fields

Revision ID: 08521e3d36ad
Revises: e5f7a9b1c3d4
Create Date: 2026-10-15 05:47:29.279911

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


# revision identifiers, used by Alembic.
revision: str = '08521e3d36ad'
down_revision: Union[str, None] = 'e5f7a9b1c3d4'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('welfare_program', sa.Column('source', sa.String(20), nullable=True))
    op.add_column('welfare_program', sa.Column('external_id', sa.String(60), nullable=True))
    op.add_column('welfare_program', sa.Column('selection_criteria', sa.Text(), nullable=True))
    op.add_column('welfare_program', sa.Column('required_documents', sa.Text(), nullable=True))
    op.add_column('welfare_program', sa.Column('application_period_text', sa.Text(), nullable=True))
    op.add_column('welfare_program', sa.Column('source_url', sa.String(500), nullable=True))
    op.add_column('welfare_program', sa.Column('eligibility_conditions', postgresql.JSONB(), nullable=True))
    op.create_unique_constraint(
        'uq_welfare_program_source_external_id', 'welfare_program', ['source', 'external_id'])


def downgrade() -> None:
    op.drop_constraint('uq_welfare_program_source_external_id', 'welfare_program', type_='unique')
    op.drop_column('welfare_program', 'eligibility_conditions')
    op.drop_column('welfare_program', 'source_url')
    op.drop_column('welfare_program', 'application_period_text')
    op.drop_column('welfare_program', 'required_documents')
    op.drop_column('welfare_program', 'selection_criteria')
    op.drop_column('welfare_program', 'external_id')
    op.drop_column('welfare_program', 'source')
