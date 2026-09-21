"""개발용 시드 데이터.

실행: docker compose run --rm api python scripts/seed.py
주의: 기존 데이터를 모두 지우고 다시 넣습니다. 개발 환경에서만 사용하세요.
"""

import asyncio
import uuid
from datetime import date

from sqlalchemy import delete, select

from app.core.db import SessionLocal
from app.core.security import hash_secret
from app.models import AdminAccount, KioskDevice, KioskSession, Member, Village

# 프론트가 고정값으로 쓸 수 있도록 개발용 단말 ID를 고정합니다.
DEV_DEVICE_ID = uuid.UUID("00000000-0000-0000-0000-000000000001")
DEV_DEVICE_KEY = "test-device-key"

PEOPLE = [
    ("김영수", date(1948, 3, 12)),
    ("박순자", date(1951, 7, 4)),
    ("이만석", date(1945, 11, 28)),
    ("김영수", date(1953, 2, 9)),   # 동명이인 확인용
]
DEFAULT_PIN = "1234"


async def main() -> None:
    async with SessionLocal() as s:
        # 1) 기존 데이터 정리 — 참조하는 쪽부터 지웁니다
        await s.execute(delete(KioskSession))
        await s.execute(delete(Member))
        await s.execute(delete(KioskDevice))
        await s.execute(delete(AdminAccount))
        await s.execute(delete(Village))
        await s.commit()

        # 2) 마을 먼저 확정 (다른 표가 이걸 참조합니다)
        village_id = uuid.uuid4()
        s.add(Village(
            village_id=village_id,
            village_name="가상마을",
            sigungu_code="00000",
            eupmyeon_code="00000",
            is_virtual=True,
        ))
        await s.commit()

        # 3) 단말과 관리자 계정
        s.add(KioskDevice(
            device_id=DEV_DEVICE_ID,
            village_id=village_id,
            device_key_hash=hash_secret(DEV_DEVICE_KEY),
            device_status="ACTIVE",
        ))
        s.add(AdminAccount(
            account_id=uuid.uuid4(),
            login_id="admin",
            password_hash=hash_secret("admin1234"),
            role="LOCAL_GOV",
            region_code="00000",
        ))

        # 4) 주민
        for name, birth in PEOPLE:
            s.add(Member(
                member_id=uuid.uuid4(),
                village_id=village_id,
                name=name,
                birth_date=birth,
                registration_status="REGISTERED",
                pin_hash=hash_secret(DEFAULT_PIN),
                name_search_key=name,
            ))

        await s.commit()

        members = (await s.execute(
            select(Member).order_by(Member.name, Member.birth_date)
        )).scalars().all()

        print("시드 완료")
        print(f"  village_id : {village_id}")
        print(f"  device_id  : {DEV_DEVICE_ID}")
        print(f"  주민 {len(members)}명 (PIN 공통 {DEFAULT_PIN})")
        for m in members:
            print(f"    - {m.name} / {m.birth_date}")
        print("  관리자     : admin / admin1234")


if __name__ == "__main__":
    asyncio.run(main())