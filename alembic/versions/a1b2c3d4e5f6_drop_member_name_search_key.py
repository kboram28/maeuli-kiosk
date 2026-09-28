"""drop unused member.name_search_key (PM 검토: v15 이름 고르기 삭제로 사용처 없음)

Revision ID: a1b2c3d4e5f6
Revises: c8e0f2a4b6d7
Create Date: 2026-09-28 11:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'a1b2c3d4e5f6'
down_revision: Union[str, None] = 'c8e0f2a4b6d7'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.drop_column('member', 'name_search_key')


def downgrade() -> None:
    op.add_column('member', sa.Column('name_search_key', sa.String(120), nullable=False,
                                       server_default=''))
