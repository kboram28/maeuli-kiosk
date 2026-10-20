"""encrypt member.face_embedding (pgvector float[] -> encrypted bytea)

Revision ID: f6a8c0d2e4b6
Revises: 08521e3d36ad
Create Date: 2026-10-19

[백엔드 추가] 261019 — 생체정보(얼굴 특징값)를 앱에서 암호화해 저장하도록 바꾼다
(app/core/crypto.py). DB가 더 이상 평문 벡터를 들고 있지 않으므로 cosine_distance도
더 이상 계산할 수 없다 — 비교는 app/api/auth.py가 복호화해서 직접 한다.
G3는 얼굴 인식 자체를 쓰지 않아 기존 face_embedding 값이 없다(전부 NULL) — vector와
bytea는 암묵 변환이 안 되므로, 값을 보존할 필요도 없어 컬럼을 통째로 drop 후 새로 만든다.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from pgvector.sqlalchemy import Vector


revision: str = 'f6a8c0d2e4b6'
down_revision: Union[str, None] = '08521e3d36ad'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.drop_column('member', 'face_embedding')
    op.add_column('member', sa.Column('face_embedding', sa.LargeBinary(), nullable=True))


def downgrade() -> None:
    op.execute('CREATE EXTENSION IF NOT EXISTS vector')
    op.drop_column('member', 'face_embedding')
    op.add_column('member', sa.Column('face_embedding', Vector(512), nullable=True))
