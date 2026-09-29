"""공지 출처 구분(source_type) 추가 — 지자체/이장님

지금은 공지를 지자체 담당자만 올리지만, 나중에 이장님이 직접 공지를 올리는
기능이 생길 걸 대비해 어느 쪽이 올린 공지인지 구분하는 값을 미리 만들어 둔다.
기존 공지는 전부 지자체가 올린 것이므로 기본값 LOCAL_GOV로 채운다.

Revision ID: b7c9e1f3a5d7
Revises: a1b2c3d4e5f6
Create Date: 2026-09-29
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = 'b7c9e1f3a5d7'
down_revision: Union[str, None] = 'a1b2c3d4e5f6'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        'notice',
        sa.Column('source_type', sa.String(length=30), nullable=False,
                  server_default='LOCAL_GOV'),
    )


def downgrade() -> None:
    op.drop_column('notice', 'source_type')
