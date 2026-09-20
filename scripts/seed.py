import asyncio
import uuid
from datetime import date

from sqlalchemy import delete, select

from app.core.db import SessionLocal
from app.core.security import hash_secret
from app.models import AdminAccount, KioskDevice, KioskSession, Member, Village


async def main():
    async with SessionLocal() as s:
        # 기존 데이터 정리 (개발 환경 전용) — 참조하는 쪽부터 지웁니다
        await s.execute(delete(KioskSession))
        await s.execute(delete(Member))
        await s.execute(delete(KioskDevice))
        await s.execute(delete(AdminAccount))
        await s.execute(delete(Village))
        await s.commit()

        # 1) 마을 먼저 확정
        village_id = uuid.uuid4()
        s.add(Village(village_id=village_id, village_name="가상마을",
                      sigungu_code="00000", eupmyeon_code="00000", is_virtual=True))
        await s.commit()

        # 2) 마을을 참조하는 것들
        s.add(KioskDevice(device_id=uuid.uuid4(), village_id=village_id,
                          device_key_hash=hash_secret("test-device-key"),
                          device_status="ACTIVE"))
        s.add(AdminAccount(account_id=uuid.uuid4(), login_id="admin",
                           password_hash=hash_secret("admin1234"),
                           role="LOCAL_GOV", region_code="00000"))

        people = [
            ("김영수", date(1948, 3, 12)),
            ("박순자", date(1951, 7, 4)),
            ("이만석", date(1945, 11, 28)),
            ("김영수", date(1953, 2, 9)),
        ]
        for name, birth in people:
            s.add(Member(member_id=uuid.uuid4(), village_id=village_id,
                         name=name, birth_date=birth,
                         registration_status="REGISTERED",
                         pin_hash=hash_secret("1234"), name_search_key=name))

        await s.commit()

        count = len((await s.execute(select(Member))).scalars().all())
        print(f"시드 완료 — 주민 {count}명")


asyncio.run(main())