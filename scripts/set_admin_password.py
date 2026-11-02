"""관리자 계정 비밀번호 바꾸기. [백엔드 추가] 261102

seed_admin.py 의 비밀번호(dev1234 등)는 레포에 공개돼 있으므로, 실서버에서는 시드 뒤에 이 스크립트로 바꾼다.
비밀번호는 명령어 인자로 받지 않고 화면에 보이지 않게 입력받는다(셸 기록·프로세스 목록에 남지 않게).
바꾸면 그 계정의 로그인 토큰을 지워서 다시 로그인하게 한다.

실행: docker compose exec api python -m scripts.set_admin_password dev
"""
import asyncio
import getpass
import sys

from sqlalchemy import select

from app.core.admin_auth import revoke_admin_tokens
from app.core.db import SessionLocal
from app.core.security import hash_secret
from app.models.mvp import AdminAccount

MIN_LENGTH = 10


async def main(login_id: str) -> None:
    async with SessionLocal() as s:
        acc = (await s.execute(
            select(AdminAccount).where(AdminAccount.login_id == login_id))).scalar_one_or_none()
        if acc is None:
            raise SystemExit(f"'{login_id}' 계정이 없습니다.")
        password = getpass.getpass(f"{login_id} 새 비밀번호({MIN_LENGTH}자 이상): ")
        if len(password) < MIN_LENGTH:
            raise SystemExit(f"{MIN_LENGTH}자 이상으로 넣어 주세요.")
        if getpass.getpass("한 번 더: ") != password:
            raise SystemExit("두 번 넣은 비밀번호가 다릅니다.")
        acc.password_hash = hash_secret(password)
        await s.commit()
        await revoke_admin_tokens(acc.account_id)
        print(f"{login_id} 비밀번호를 바꿨습니다. 이 계정은 다시 로그인해야 합니다.")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("사용법: python -m scripts.set_admin_password <로그인 ID>")
    asyncio.run(main(sys.argv[1]))
