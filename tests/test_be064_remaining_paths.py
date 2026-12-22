"""BE-064 회귀 테스트 — 11/4 연결실행결과(04_확인자료)에서 "보고만 되고 자동 테스트로
안 남아있던" 두 경로를 자동화한다.
1) 얼굴 실패 → PIN 전환 코드(fallback_reason=FACE_FAILED)가 실제로 내려오는지,
   반복 실패 시 단말이 잠기는지(전환 조건)
2) HELP_NOT_OPEN — 모집 중이 아닌 품앗이에 지원하면 팝업 문구가 명세대로 내려오는지
"""
import random

from app.api.auth import _face_fail_key, _face_lock_key
from app.core.config import settings
from app.core.security import hash_device_key
from tests.conftest import KIM, KIOSK, PARK, db_run, face_proof  # [백엔드 수정] 261222 — 카메라 서명(보안 점검 B)


def _device_id() -> str:
    async def f(s):
        from sqlalchemy import select
        from app.models.mvp import KioskDevice
        row = (await s.execute(
            select(KioskDevice.device_id).where(
                KioskDevice.device_key_hash == hash_device_key(KIOSK["X-Kiosk-Key"])))).scalar_one()
        return str(row)
    return db_run(f)


def _redis_op(op):
    """db_run과 같은 이유(새 이벤트 루프)로, 전역 redis_client를 재사용하지 않고 그때그때
    새 연결을 만들어 쓰고 닫는다 — 안 그러면 두 번째 asyncio.run부터 'Event loop is closed'."""
    import redis.asyncio as aioredis

    async def f(s):
        r = aioredis.from_url(settings.redis_url, decode_responses=True)
        try:
            return await op(r)
        finally:
            await r.aclose()
    return db_run(f)


def test_face_mismatch_returns_pin_fallback_reason(client):
    session = client.post("/sessions", json={}, headers=KIOSK).json()
    h = {**KIOSK, "Authorization": "Bearer " + session["session_token"]}
    random.seed("be064-no-match")
    wrong_embedding = [random.uniform(-1, 1) for _ in range(512)]

    r = client.post(f"/sessions/{session['session_id']}/identity/verification/face",
                    json={"embedding": wrong_embedding, "proof": face_proof("verify", wrong_embedding)}, headers=h)
    assert r.status_code == 401, r.text
    body = r.json()
    assert body["error_code"] == "IDENTITY_FAILED"
    assert body["details"]["fallback_reason"] == "FACE_FAILED"   # Front가 이 신호로 PIN 화면으로 전환
    client.post(f"/sessions/{session['session_id']}/end", json={"end_reason": "button"}, headers=h)


def test_repeated_face_failures_lock_device_then_recovers(client):
    device_id = _device_id()
    fail_key, lock_key = _face_fail_key(device_id), _face_lock_key(device_id)

    def clear():
        _redis_op(lambda r: r.delete(fail_key, lock_key))
    clear()

    try:
        random.seed("be064-lock")
        last_status = None
        for _ in range(10):   # identity.face_fail_lock_count 기본값 10
            session = client.post("/sessions", json={}, headers=KIOSK).json()
            h = {**KIOSK, "Authorization": "Bearer " + session["session_token"]}
            embedding = [random.uniform(-1, 1) for _ in range(512)]
            r = client.post(f"/sessions/{session['session_id']}/identity/verification/face",
                            json={"embedding": embedding, "proof": face_proof("verify", embedding)}, headers=h)
            last_status = r.json()
            client.post(f"/sessions/{session['session_id']}/end", json={"end_reason": "button"}, headers=h)

        assert last_status["details"]["fallback_reason"] == "FACE_FAILED"
        locked = _redis_op(lambda r: r.exists(lock_key))
        assert locked   # 10번째 실패에서 단말이 잠겨야 한다(얼굴 시도 자체를 더 안 해보고 바로 실패 처리)
    finally:
        clear()   # 단말 잠금을 되돌려서 다른 테스트·개발 작업에 영향 없게 한다


def test_help_not_open_popup_matches_spec(kiosk, make_request):
    rid, _ = make_request(KIM, status="CANCELLED")
    k = kiosk(PARK)
    r = _apply(k, rid)
    assert r.status_code == 409, r.text
    body = r.json()
    assert body["error_code"] == "HELP_NOT_OPEN"
    assert body["user_sentences"] == ["지금은 참여할 수 없는 품앗이예요.", "다른 모집을 확인해 주세요."]


def _apply(k, help_request_id: str):
    return k.post(f"/help-requests/{help_request_id}/applications", json={"confirmed": True})
