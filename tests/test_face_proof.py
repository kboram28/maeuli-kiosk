"""얼굴 임베딩 서명 확인. [백엔드 추가] 261222 — 보안 점검 B (app/core/face_proof.py).

카메라 프로그램이 서명한 결과만 얼굴 로그인·등록에 쓴다. 서명이 없거나, 위조됐거나, 다시 쓰였거나,
다른 모드(등록용 ↔ 로그인용)거나, 오래된 것이면 평소 얼굴 실패(FACE_FAILED → PIN 전환)와 같은 응답이다.
"""
import random
import time

import redis

from app.api.auth import _face_fail_key, _face_lock_key
from app.core.config import settings
from tests.conftest import KIOSK, LEE, face_proof
from tests.test_be064_remaining_paths import _device_id


def _session(client, who=None):
    s = client.post("/sessions", json={}, headers=KIOSK).json()
    h = {**KIOSK, "Authorization": "Bearer " + s["session_token"]}
    if who:
        r = client.post(f"/sessions/{s['session_id']}/identity/verification",
                        json={"phone": who[0], "pin": who[1]}, headers=h)
        assert r.status_code == 200, r.text
    return s["session_id"], h


def _end(client, sid, h):
    client.post(f"/sessions/{sid}/end", json={"end_reason": "button"}, headers=h)


def _verify(client, embedding, proof):
    sid, h = _session(client)
    body = {"embedding": embedding} if proof is None else {"embedding": embedding, "proof": proof}
    r = client.post(f"/sessions/{sid}/identity/verification/face", json=body, headers=h)
    _end(client, sid, h)
    return r


def _clear_device_face_lock():
    device_id = _device_id()
    r = redis.Redis.from_url(settings.redis_url)
    r.delete(_face_fail_key(device_id), _face_lock_key(device_id))
    r.close()


def test_face_login_requires_valid_camera_proof(client):
    assert settings.face_proof_required and settings.face_camera_secret, "테스트에는 FACE_CAMERA_SECRET 이 필요"
    random.seed("face-proof-lee")
    embedding = [random.uniform(-1, 1) for _ in range(512)]
    _clear_device_face_lock()

    # 서명 없는 등록은 거절
    sid, h = _session(client, LEE)
    r = client.post(f"/sessions/{sid}/identity/face-registration",
                    json={"embedding": embedding, "consent": True}, headers=h)
    assert r.status_code == 400 and r.json()["error_code"] == "FACE_PROOF_INVALID", r.text
    # 로그인용 서명으로 등록하는 것도 거절 (모드가 다름)
    r = client.post(f"/sessions/{sid}/identity/face-registration",
                    json={"embedding": embedding, "consent": True,
                          "proof": face_proof("verify", embedding)}, headers=h)
    assert r.status_code == 400 and r.json()["error_code"] == "FACE_PROOF_INVALID", r.text
    # 올바른 서명이면 등록
    r = client.post(f"/sessions/{sid}/identity/face-registration",
                    json={"embedding": embedding, "consent": True,
                          "proof": face_proof("register", embedding)}, headers=h)
    assert r.status_code == 200, r.text
    _end(client, sid, h)

    try:
        def assert_rejected(resp):
            assert resp.status_code == 401, resp.text
            assert resp.json()["details"]["fallback_reason"] == "FACE_FAILED"

        # 같은 얼굴 값이어도 서명이 없으면 로그인 안 됨 (사진으로 만든 값을 바로 보내는 공격)
        assert_rejected(_verify(client, embedding, None))
        # 서명 위조
        forged = face_proof("verify", embedding)
        forged["sig"] = ("0" if forged["sig"][0] != "0" else "1") + forged["sig"][1:]
        assert_rejected(_verify(client, embedding, forged))
        # 다른 얼굴 값에 붙어 있던 서명을 가져다 씀
        other = [x + 0.001 for x in embedding]
        assert_rejected(_verify(client, embedding, face_proof("verify", other)))
        # 등록용 서명으로 로그인
        assert_rejected(_verify(client, embedding, face_proof("register", embedding)))
        # 오래된 서명 (10분 전)
        assert_rejected(_verify(client, embedding, face_proof("verify", embedding, ts=int(time.time()) - 600)))

        # 올바른 서명이면 로그인되고, 같은 서명을 다시 쓰면 거절
        good = face_proof("verify", embedding)
        r = _verify(client, embedding, good)
        assert r.status_code == 200 and r.json()["identity_method"] == "FACE", r.text
        assert_rejected(_verify(client, embedding, good))
    finally:
        sid, h = _session(client, LEE)
        client.delete(f"/sessions/{sid}/identity/face-registration", headers=h)
        _end(client, sid, h)
        _clear_device_face_lock()
