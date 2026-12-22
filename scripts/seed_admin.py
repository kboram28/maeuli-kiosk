"""관리자 시드 — 역할 3종 계정을 넣는다 (명세서 v15: G3 는 역할별 시드 계정, 비밀번호는 해시로 저장).

  admin / admin1234  지자체 담당자(LOCAL_GOV)  담당 지역 = 가상마을이 속한 지역(00000)
  head  / head1234   이장님(VILLAGE_HEAD)       담당 마을 = 가상마을
  mart  / mart1234   마트 담당자(MART_STAFF)     거래 마을 = 가상마을, 소속 마트 MART-001
  eqstaff / eqstaff1234 농기계 담당자(EQUIPMENT_STAFF) 소속 사업소 EQ-SITE-001 [백엔드 추가] 261012
  dev   / dev1234    제작자(DEVELOPER)           담당 범위 없음(전체) [백엔드 추가] 261102
위 비밀번호는 로컬·테스트 전용이며 저장소에 공개돼 있다. --dev-passwords 를 줄 때만 쓴다.

실행:
  docker compose exec api python -m scripts.seed_admin                  # 계정마다 무작위 비밀번호 (화면에 한 번만 출력)
  docker compose exec api python -m scripts.seed_admin --dev-passwords  # 로컬·테스트: 위 공개 비밀번호 (tests/ 가 이 값을 씀)

[백엔드 수정] 261222 — 보안 점검 A: 공개 저장소에 적힌 비밀번호(특히 전체 권한 dev/dev1234)가 그대로
운영 서버에 들어갈 수 있어서, 옵션 없이 실행하면 무작위 비밀번호를 만들도록 바꿨다.
"""
import argparse
import asyncio
import secrets
import uuid

from sqlalchemy import delete, select

from app.core.db import SessionLocal
from app.core.security import hash_secret
from app.models.mvp import AccountVillage, AdminAccount, Village

# (로그인 ID, 비밀번호, 역할, 표시 이름, 담당 지역, 소속 마트, 담당 마을 부여 여부, 소속 농기계 사업소)
ACCOUNTS = [
    ("admin", "admin1234", "LOCAL_GOV", "지자체 담당자", "00000", None, False, None),
    ("head", "head1234", "VILLAGE_HEAD", "이장님", None, None, True, None),
    ("mart", "mart1234", "MART_STAFF", "마트 담당자", None, "MART-001", True, None),
    # [백엔드 추가] 261012
    ("eqstaff", "eqstaff1234", "EQUIPMENT_STAFF", "농기계 담당자", None, None, False, "EQ-SITE-001"),
    # [백엔드 추가] 261102 — FE 요청: 시험용 제작자 계정
    ("dev", "dev1234", "DEVELOPER", "마을이 제작팀", None, None, False, None),
]


async def main(dev_passwords: bool = False) -> None:
    # [백엔드 수정] 261222 — 보안 점검 A: 기본은 계정마다 무작위 비밀번호
    accounts = [a if dev_passwords else (a[0], secrets.token_urlsafe(12), *a[2:]) for a in ACCOUNTS]
    async with SessionLocal() as s:
        village = (await s.execute(
            select(Village).where(Village.is_virtual.is_(True)))).scalars().first()
        if village is None:
            raise SystemExit("가상 마을이 없습니다. 먼저 scripts/seed.py 를 실행하세요.")
        for login_id, password, role, name, region, mart_id, has_village, equipment_site_id in accounts:
            acc = (await s.execute(
                select(AdminAccount).where(AdminAccount.login_id == login_id))).scalar_one_or_none()
            if acc is None:
                acc = AdminAccount(account_id=uuid.uuid4(), login_id=login_id)
                s.add(acc)
            acc.password_hash = hash_secret(password)
            acc.role, acc.display_name = role, name
            acc.region_code, acc.mart_id, acc.is_active = region, mart_id, True
            acc.equipment_site_id = equipment_site_id  # [백엔드 추가] 261012
            await s.flush()
            await s.execute(delete(AccountVillage).where(AccountVillage.account_id == acc.account_id))
            if has_village:
                s.add(AccountVillage(account_id=acc.account_id, village_id=village.village_id))
        await s.commit()
        print("관리자 계정:", ", ".join(f"{a[0]}/{a[1]}({a[2]})" for a in accounts))
        if not dev_passwords:
            print("위 비밀번호는 다시 볼 수 없습니다. 지금 안전한 곳에 적어 두세요.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="관리자 시드 계정 만들기")
    parser.add_argument("--dev-passwords", action="store_true",
                        help="로컬·테스트 전용: 저장소에 공개된 시험 비밀번호(admin1234 등)를 쓴다")
    asyncio.run(main(parser.parse_args().dev_passwords))
