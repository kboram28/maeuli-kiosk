"""spec v15: notice_version fields (event_date ... info_type)

Revision ID: f5b7c9d1e3a4
Revises: e4a6b8c0d2f3
Create Date: 2026-09-24 05:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'f5b7c9d1e3a4'
down_revision: Union[str, None] = 'e4a6b8c0d2f3'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

COLUMNS = [
    ('event_date', sa.String(100)), ('event_place', sa.String(200)),
    ('application_deadline', sa.String(100)), ('preparation', sa.Text()),
    ('cost', sa.String(200)), ('contact', sa.String(200)),
    ('operating_hours', sa.String(200)), ('target_conditions', sa.Text()),
    ('how_to_apply', sa.Text()), ('source', sa.String(300)), ('info_type', sa.String(60)),
]


def upgrade() -> None:
    for name, type_ in COLUMNS:
        op.add_column('notice_version', sa.Column(name, type_, nullable=True))


def downgrade() -> None:
    for name, _ in reversed(COLUMNS):
        op.drop_column('notice_version', name)
