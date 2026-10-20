"""encrypt member.name (plaintext varchar -> encrypted bytea)

Revision ID: a3c5e7f9b1d3
Revises: f6a8c0d2e4b6
Create Date: 2026-10-19

[백엔드 추가] 261019 — 이름(member.name)을 앱에서 암호화해 저장하도록 바꾼다
(app/core/crypto.py, 얼굴 특징값과 같은 방식). 이름은 이미 실제 값이 들어있는
회원이 있을 수 있으므로(얼굴과 달리 비워둘 수 없음), 기존 평문 값을 암호화해서
그대로 옮긴다 — 데이터 유실 없이 타입만 바뀐다.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

from app.core.crypto import encrypt_text

revision: str = 'a3c5e7f9b1d3'
down_revision: Union[str, None] = 'f6a8c0d2e4b6'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

def upgrade() -> None:
    op.add_column('member', sa.Column('name_enc', sa.LargeBinary(), nullable=True))

    conn = op.get_bind()
    rows = conn.execute(sa.text("SELECT member_id, name FROM member")).fetchall()
    for member_id, name in rows:
        conn.execute(
            sa.text("UPDATE member SET name_enc = :enc WHERE member_id = :id"),
            {"enc": encrypt_text(name), "id": member_id},
        )

    op.drop_column('member', 'name')
    op.alter_column('member', 'name_enc', new_column_name='name', nullable=False)


def downgrade() -> None:
    # 암호화된 값은 운영 중 쓰던 키가 있어야 평문으로 되돌릴 수 있다 — 여기서는 컬럼
    # 구조만 되돌리고 값은 비워둔다(되돌릴 경우 사실상 재입력이 필요함을 알린다).
    op.add_column('member', sa.Column('name_plain', sa.String(60), nullable=True))
    op.execute("UPDATE member SET name_plain = '(복구 필요)'")
    op.drop_column('member', 'name')
    op.alter_column('member', 'name_plain', new_column_name='name', nullable=False)
