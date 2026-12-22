"""/api/ai/chat 인증·호출 제한. [백엔드 추가] 261222 — 보안 점검 C.

세션 없이(단말 키·토큰 없이) 부르면 OpenAI 를 부르기 전에 401 SESSION_INVALID.
단말 하나가 1분에 AI_CHAT_PER_DEVICE_PER_MINUTE 번을 넘기면 429 RATE_LIMITED.
두 경우 모두 모델을 부르기 전에 끝나므로 요금이 들지 않는다.
"""
import time

import redis

from app.api.ai import AI_CHAT_PER_DEVICE_PER_MINUTE
from app.core.config import settings
from tests.conftest import KIOSK
from tests.test_be064_remaining_paths import _device_id


def test_chat_without_session_is_rejected(client):
    r = client.post("/ai/chat", json={"message": "공지 보여줘"})
    assert r.status_code == 401 and r.json()["error_code"] == "SESSION_INVALID", r.text
    # 단말 키만 있고 세션이 없어도 거절
    r = client.post("/ai/chat", json={"message": "공지 보여줘"}, headers=KIOSK)
    assert r.status_code == 401 and r.json()["error_code"] == "SESSION_INVALID", r.text
    # 없는 토큰
    r = client.post("/ai/chat", json={"message": "공지 보여줘", "session_token": "not-a-token"}, headers=KIOSK)
    assert r.status_code == 401, r.text


def test_chat_session_token_needs_matching_kiosk_key(client):
    s = client.post("/sessions", json={}, headers=KIOSK).json()
    try:
        # 토큰은 맞지만 단말 키가 없으면 세션으로 인정하지 않는다
        r = client.post("/ai/chat", json={"message": "공지 보여줘"},
                        headers={"Authorization": "Bearer " + s["session_token"]})
        assert r.status_code == 401, r.text
    finally:
        client.post(f"/sessions/{s['session_id']}/end", json={"end_reason": "button"},
                    headers={**KIOSK, "Authorization": "Bearer " + s["session_token"]})


def test_chat_rate_limited_per_device(client):
    s = client.post("/sessions", json={}, headers=KIOSK).json()
    h = {**KIOSK, "Authorization": "Bearer " + s["session_token"]}
    r = redis.Redis.from_url(settings.redis_url)
    minute = int(time.time() // 60)
    keys = [f"ai_chat_rate:{_device_id()}:{m}" for m in (minute, minute + 1)]
    try:
        for k in keys:   # 분이 바뀌는 순간에 걸려도 맞도록 지금·다음 분 모두 한도까지 채운다
            r.set(k, AI_CHAT_PER_DEVICE_PER_MINUTE, ex=120)
        resp = client.post("/ai/chat", json={"message": "공지 보여줘"}, headers=h)
        assert resp.status_code == 429, resp.text
        assert resp.json()["error_code"] == "RATE_LIMITED" and resp.json()["user_sentences"]
    finally:
        r.delete(*keys)
        r.close()
        client.post(f"/sessions/{s['session_id']}/end", json={"end_reason": "button"}, headers=h)


def test_debug_trace_is_off_by_default():
    from app.core.config import Settings
    assert Settings.model_fields["ai_debug_trace"].default is False
