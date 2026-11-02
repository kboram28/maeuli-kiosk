"""관리자 시드 — 역할 3종 계정을 넣는다 (명세서 v15: G3 는 역할별 시드 계정, 비밀번호는 해시로 저장).

  admin / admin1234  지자체 담당자(LOCAL_GOV)  담당 지역 = 가상마을이 속한 지역(00000)
  head  / head1234   이장님(VILLAGE_HEAD)       담당 마을 = 가상마을
  mart  / mart1234   마트 담당자(MART_STAFF)     거래 마을 = 가상마을, 소속 마트 MART-001
  eqstaff / eqstaff1234 농기계 담당자(EQUIPMENT_STAFF) 소속 사업소 EQ-SITE-001 [백엔드 추가] 261012
  dev   / dev1234    제작자(DEVELOPER)           담당 범위 없음(전체) [백엔드 추가] 261102
개발용 비밀번호입니다. 여러 번 실행해도 같은 결과입니다.
실행: docker compose run --rm api python -m scripts.seed_admin
"""
import asyncio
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


async def main() -> None:
    async with SessionLocal() as s:
        village = (await s.execute(
            select(Village).where(Village.is_virtual.is_(True)))).scalars().first()
        if village is None:
            raise SystemExit("가상 마을이 없습니다. 먼저 scripts/seed.py 를 실행하세요.")
        for login_id, password, role, name, region, mart_id, has_village, equipment_site_id in ACCOUNTS:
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
        print("관리자 계정:", ", ".join(f"{a[0]}/{a[1]}({a[2]})" for a in ACCOUNTS))


if __name__ == "__main__":
    asyncio.run(main())
