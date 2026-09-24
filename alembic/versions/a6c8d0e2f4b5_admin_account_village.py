"""admin: account_village table, admin_account.display_name / mart_id

Revision ID: a6c8d0e2f4b5
Revises: f5b7c9d1e3a4
Create Date: 2026-09-24 06:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision: str = 'a6c8d0e2f4b5'
down_revision: Union[str, None] = 'f5b7c9d1e3a4'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('admin_account', sa.Column('display_name', sa.String(60), nullable=True))
    op.add_column('admin_account', sa.Column('mart_id', sa.String(30), nullable=True))
    op.create_table('account_village',
        sa.Column('account_id', postgresql.UUID(as_uuid=True),
                  sa.ForeignKey('admin_account.account_id'), primary_key=True),
        sa.Column('village_id', postgresql.UUID(as_uuid=True),
                  sa.ForeignKey('village.village_id'), primary_key=True),
    )


def downgrade() -> None:
    op.drop_table('account_village')
    op.drop_column('admin_account', 'mart_id')
    op.drop_column('admin_account', 'display_name')
