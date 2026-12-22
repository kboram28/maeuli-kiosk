"""키오스크 단말 키 발급·목록·폐기. [백엔드 추가] 261222 — 보안 점검 3

왜: 예전에는 프론트 빌드에 단말 키(dev-kiosk-key) 하나를 박아 넣어서, maeuli.kr 화면 코드를 연 사람은
누구나 그 키로 서버를 부를 수 있었고, 단말 한 대만 막는 것도 불가능했다. 이제는 단말마다 키를 따로 발급하고,
키오스크를 설치할 때 화면의 설정 칸(https://maeuli.kr/?setup)에 한 번 입력한다(브라우저에 저장됨).

실행 (api 컨테이너 안에서):
  docker compose exec api python -m scripts.device_keys list
  docker compose exec api python -m scripts.device_keys issue --location "마을회관 1층"
  docker compose exec api python -m scripts.device_keys issue --village "가상마을" --location "경로당"
  docker compose exec api python -m scripts.device_keys revoke <device_id>
  docker compose exec api python -m scripts.device_keys revoke-dev     # 공개된 dev-kiosk-key 단말을 막는다 (운영 서버에서 꼭)

- 키는 발급할 때 화면에 한 번만 보인다. DB 에는 해시만 남으므로 잃어버리면 새로 발급하고 옛 단말은 폐기한다.
- 폐기는 지우지 않고 revoked_at 을 남긴다 (세션·감사 기록이 이 단말을 가리키기 때문).
"""
import argparse
import asyncio
import secrets
import uuid

from sqlalchemy import select

from app.core.db import SessionLocal
from app.core.security import hash_device_key
from app.core.time import utcnow
from app.models import KioskDevice, Village

DEV_KEY = "dev-kiosk-key"   # scripts/seed.py 가 넣는 공개 개발용 키 (저장소에 적혀 있음)


async def list_devices() -> None:
    dev_hash = hash_device_key(DEV_KEY)
    async with SessionLocal() as s:
        rows = (await s.execute(
            select(KioskDevice, Village.village_name)
            .join(Village, Village.village_id == KioskDevice.village_id)
            .order_by(KioskDevice.issued_at))).all()
    if not rows:
        print("등록된 단말이 없습니다.")
        return
    for d, village_name in rows:
        state = "폐기됨" if d.revoked_at else d.device_status
        dev = "  ← 공개된 dev-kiosk-key (운영이면 revoke-dev)" if d.device_key_hash == dev_hash and not d.revoked_at else ""
        print(f"{d.device_id}  {state:8}  {village_name}  {d.install_location or '-'}{dev}")


async def issue(village_name: str | None, location: str | None) -> None:
    async with SessionLocal() as s:
        q = select(Village).order_by(Village.village_name)
        if village_name:
            q = q.where(Village.village_name == village_name)
        villages = (await s.execute(q)).scalars().all()
        if not villages:
            raise SystemExit(f"마을을 찾지 못했습니다: {village_name!r}")
        if len(villages) > 1:
            names = ", ".join(v.village_name for v in villages)
            raise SystemExit(f"마을이 여러 개입니다. --village 로 하나를 고르세요: {names}")
        village = villages[0]

        key = secrets.token_urlsafe(32)
        device = KioskDevice(device_id=uuid.uuid4(), village_id=village.village_id,
                             device_key_hash=hash_device_key(key), device_status="ACTIVE",
                             issued_at=utcnow(), install_location=location)
        s.add(device)
        await s.commit()

    print("단말 키를 발급했습니다. 이 키는 지금 한 번만 보입니다 — 키오스크 설정 화면에 입력하세요.")
    print(f"  마을    : {village.village_name}")
    print(f"  장소    : {location or '-'}")
    print(f"  단말 ID : {device.device_id}")
    print(f"  단말 키 : {key}")
    print("설치: 키오스크에서 https://<사이트 주소>/?setup 을 열고 위 단말 키를 입력합니다.")


async def revoke(device_id: uuid.UUID | None, *, dev_key: bool = False) -> None:
    async with SessionLocal() as s:
        if dev_key:
            devices = (await s.execute(select(KioskDevice).where(
                KioskDevice.device_key_hash == hash_device_key(DEV_KEY),
                KioskDevice.revoked_at.is_(None)))).scalars().all()
        else:
            d = await s.get(KioskDevice, device_id)
            devices = [d] if d and d.revoked_at is None else []
        if not devices:
            print("폐기할 단말이 없습니다 (없거나 이미 폐기됨).")
            return
        now = utcnow()
        for d in devices:
            d.device_status = "REVOKED"
            d.revoked_at = now
        await s.commit()
    for d in devices:
        print(f"폐기했습니다: {d.device_id} ({d.install_location or '-'}) — 이 키로는 더 이상 서버를 부를 수 없습니다.")


def main() -> None:
    p = argparse.ArgumentParser(description="키오스크 단말 키 발급·목록·폐기")
    sub = p.add_subparsers(dest="cmd", required=True)
    sub.add_parser("list", help="단말 목록")
    pi = sub.add_parser("issue", help="새 단말 키 발급 (한 번만 출력)")
    pi.add_argument("--village", help="마을 이름 (마을이 하나뿐이면 생략)")
    pi.add_argument("--location", help="설치 장소 (예: 마을회관 1층)")
    pr = sub.add_parser("revoke", help="단말 폐기")
    pr.add_argument("device_id", type=uuid.UUID)
    sub.add_parser("revoke-dev", help="공개된 dev-kiosk-key 단말 폐기 (운영 서버용)")
    a = p.parse_args()

    if a.cmd == "list":
        asyncio.run(list_devices())
    elif a.cmd == "issue":
        asyncio.run(issue(a.village, a.location))
    elif a.cmd == "revoke":
        asyncio.run(revoke(a.device_id))
    else:
        asyncio.run(revoke(None, dev_key=True))


if __name__ == "__main__":
    main()
