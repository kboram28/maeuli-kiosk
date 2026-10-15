"""add member.face_embedding (pgvector 512d) for face login

Revision ID: a91fee0fa363
Revises: b7c9e1f3a5d7
Create Date: 2026-10-12

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from pgvector.sqlalchemy import Vector


revision: str = 'a91fee0fa363'
down_revision: Union[str, None] = 'b7c9e1f3a5d7'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute('CREATE EXTENSION IF NOT EXISTS vector')
    op.add_column('member', sa.Column('face_embedding', Vector(512), nullable=True))


def downgrade() -> None:
    op.drop_column('member', 'face_embedding')
