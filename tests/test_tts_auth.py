"""/api/tts 단말 키·호출 제한. [백엔드 추가] 261222 — 보안 점검 D.

단말 키 없이 부르면 401 DEVICE_UNAUTHORIZED. 단말 하나가 1분에 TTS_PER_DEVICE_PER_MINUTE 번을 넘기면 429.
둘 다 음성 합성 전에 끝나므로 TTS 서버를 쓰지 않는다.
"""
import time

import redis

from app.api.tts import TTS_PER_DEVICE_PER_MINUTE
from app.core.config import settings
from tests.conftest import KIOSK
from tests.test_be064_remaining_paths import _device_id


def test_tts_requires_kiosk_key(client):
    r = client.post("/tts", json={"text": "안녕하세요"})
    assert r.status_code == 401 and r.json()["error_code"] == "DEVICE_UNAUTHORIZED", r.text
    r = client.post("/tts", json={"text": "안녕하세요"}, headers={"X-Kiosk-Key": "wrong-key"})
    assert r.status_code == 401, r.text


def test_tts_rate_limited_per_device(client):
    r = redis.Redis.from_url(settings.redis_url)
    minute = int(time.time() // 60)
    keys = [f"tts_rate:{_device_id()}:{m}" for m in (minute, minute + 1)]
    try:
        for k in keys:
            r.set(k, TTS_PER_DEVICE_PER_MINUTE, ex=120)
        resp = client.post("/tts", json={"text": "안녕하세요"}, headers=KIOSK)
        assert resp.status_code == 429 and resp.json()["error_code"] == "RATE_LIMITED", resp.text
    finally:
        r.delete(*keys)
        r.close()
