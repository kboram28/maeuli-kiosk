"""[백엔드 추가] 261222 — 보안 점검 3: 단말마다 발급한 키로만 서버를 부를 수 있고, 폐기하면 바로 막힌다.

  docker compose exec api python -m pytest tests/test_device_keys.py
"""
import asyncio
import secrets
import uuid

from sqlalchemy import delete
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from app.core.config import settings
from app.core.security import hash_device_key
from app.core.time import utcnow
from app.models import KioskDevice
from scripts.device_keys import revoke
from scripts.seed import DEV_VILLAGE_ID
from tests.conftest import KIOSK, db_run


def _make_device(location: str) -> tuple[uuid.UUID, str]:
    key = secrets.token_urlsafe(32)
    device_id = uuid.uuid4()

    async def f(s):
        s.add(KioskDevice(device_id=device_id, village_id=DEV_VILLAGE_ID,
                          device_key_hash=hash_device_key(key), device_status="ACTIVE",
                          issued_at=utcnow(), install_location=location))
        await s.commit()
    db_run(f)
    return device_id, key


def _drop_device(device_id: uuid.UUID) -> None:
    async def f(s):
        await s.execute(delete(KioskDevice).where(KioskDevice.device_id == device_id))
        await s.commit()
    db_run(f)


def test_devices_me_needs_a_registered_key(client):
    assert client.get("/devices/me").status_code == 401
    r = client.get("/devices/me", headers={"X-Kiosk-Key": "not-a-real-key"})
    assert r.status_code == 401
    assert r.json()["error_code"] == "DEVICE_UNAUTHORIZED"


def test_devices_me_returns_village_and_location(client):
    device_id, key = _make_device("시험용 마을회관")
    try:
        r = client.get("/devices/me", headers={"X-Kiosk-Key": key})
        assert r.status_code == 200
        body = r.json()
        assert body["device_id"] == str(device_id)
        assert body["install_location"] == "시험용 마을회관"
        assert body["village_name"]
    finally:
        _drop_device(device_id)


def _run_script_without_pool(coro_fn, monkeypatch):
    """스크립트 함수를 테스트 안에서 돌린다. 앱의 SessionLocal(연결 풀)을 그대로 쓰면 이 이벤트 루프에 묶인
    연결이 풀에 남아 뒤 테스트가 깨지므로, 연결 풀 없는 세션으로 바꿔 끼운다."""
    import scripts.device_keys as dk

    async def go():
        engine = create_async_engine(settings.database_url, poolclass=NullPool)
        monkeypatch.setattr(dk, "SessionLocal", async_sessionmaker(engine, expire_on_commit=False))
        try:
            await coro_fn()
        finally:
            await engine.dispose()
    asyncio.run(go())


def test_revoked_key_is_rejected_right_away(client, monkeypatch):
    device_id, key = _make_device("폐기 시험")
    try:
        assert client.get("/devices/me", headers={"X-Kiosk-Key": key}).status_code == 200
        _run_script_without_pool(lambda: revoke(device_id), monkeypatch)   # 스크립트의 폐기 함수를 그대로 쓴다
        r = client.get("/devices/me", headers={"X-Kiosk-Key": key})
        assert r.status_code == 401
        assert client.post("/sessions", json={},
                           headers={"X-Kiosk-Key": key}).status_code == 401
    finally:
        _drop_device(device_id)


def test_dev_key_still_works_on_local_db(client):
    # 로컬·CI DB 는 seed 가 dev-kiosk-key 단말을 넣는다 (운영에서는 device_keys revoke-dev 로 막는다)
    assert client.get("/devices/me", headers=KIOSK).status_code == 200
