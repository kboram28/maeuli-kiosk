"""시험서버(db-test)에 표준 프론트 빌드가 쓰는 X-Kiosk-Key="dev-kiosk-key" 단말을 추가한다.

문제: scripts/seed.py(DEV_DEVICE_KEY="dev-kiosk-key")는 db-test에 한 번도 실행된 적이
없고, db-test는 scripts/seed_da013_test.py로만 채워져서 "da013-test-kiosk-key"만
ACTIVE였다. 그래서 표준 빌드(VITE_KIOSK_KEY=dev-kiosk-key, test.maeuli.kr이 쓰는 그 빌드)로
들어가면 전부 401 DEVICE_UNAUTHORIZED("담당자에게 말씀해 주세요")가 났다.

해결: 기존 g4_village(이미 회원·공지·장터 데이터가 있는 DA013 시험 마을)에 "dev-kiosk-key"
단말 하나를 추가로 연결한다. DA013 전용 단말(da013-test-kiosk-key)은 그대로 둔다 — 같은
마을에 단말 두 대가 있는 것과 같다. 다른 테이블은 건드리지 않는다(seed.py의 TRUNCATE와 다름).

실행: docker compose -f docker-compose.test.yml exec -T api-test python -m scripts.add_dev_kiosk_key_test
여러 번 실행해도 안전(이미 있으면 그대로 둠).
"""
import asyncio

from sqlalchemy import select

from app.core.db import SessionLocal
from app.core.security import hash_device_key
from app.models.mvp import KioskDevice, Village
from scripts.seed_da013_test import VILLAGE_ID, uid

DEVICE_ID = uid("dev_kiosk_key_device")
DEV_KIOSK_KEY = "dev-kiosk-key"


async def main() -> None:
    async with SessionLocal() as s:
        village = (await s.execute(select(Village).where(Village.village_id == VILLAGE_ID))).scalar_one_or_none()
        if village is None:
            print(f"g4_village({VILLAGE_ID})가 없습니다 — 먼저 scripts.seed_da013_test를 실행하세요.")
            return

        existing = (await s.execute(
            select(KioskDevice).where(KioskDevice.device_id == DEVICE_ID)
        )).scalar_one_or_none()
        if existing is not None:
            existing.device_key_hash = hash_device_key(DEV_KIOSK_KEY)
            existing.device_status = "ACTIVE"
            existing.revoked_at = None
            existing.village_id = VILLAGE_ID
            print("이미 있던 dev-kiosk-key 단말을 ACTIVE로 갱신했습니다.")
        else:
            s.add(KioskDevice(device_id=DEVICE_ID, village_id=VILLAGE_ID,
                               device_key_hash=hash_device_key(DEV_KIOSK_KEY),
                               device_status="ACTIVE", install_location="시험서버 표준 빌드용"))
            print("dev-kiosk-key 단말을 새로 추가했습니다.")
        await s.commit()
        print(f"  village_id : {VILLAGE_ID}")
        print(f"  device_id  : {DEVICE_ID}")
        print(f"  X-Kiosk-Key: {DEV_KIOSK_KEY}")


if __name__ == "__main__":
    asyncio.run(main())
