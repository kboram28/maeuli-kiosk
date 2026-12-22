"""관리자 로그인 실패 횟수 제한. [백엔드 추가] 261222 — 보안 점검 A.

같은 아이디로 15분 안에 5번 틀리면 15분 동안 잠긴다(429 ADMIN_LOGIN_LOCKED). 잠긴 동안은 비밀번호가 맞아도 막는다.
실제 시드 계정을 잠그지 않도록, 잠금은 없는 아이디로 확인하고 시드 계정은 실패 횟수 초기화만 확인한다.
"""
import uuid

import redis

from app.api.admin import ADMIN_LOGIN_MAX_FAILS, _login_fail_key, _login_lock_key
from app.core.config import settings


def _clear(login_id: str) -> None:
    r = redis.Redis.from_url(settings.redis_url)
    r.delete(_login_fail_key(login_id), _login_lock_key(login_id))
    r.close()


def _login(client, login_id, password):
    return client.post("/admin/auth/sessions", json={"login_id": login_id, "password": password})


def test_locks_after_max_failures(client):
    login_id = f"nobody-{uuid.uuid4().hex[:8]}"
    try:
        for _ in range(ADMIN_LOGIN_MAX_FAILS):
            r = _login(client, login_id, "wrong")
            assert r.status_code == 401 and r.json()["error_code"] == "ADMIN_AUTH_FAILED"
        r = _login(client, login_id, "wrong")
        assert r.status_code == 429, r.text
        body = r.json()
        assert body["error_code"] == "ADMIN_LOGIN_LOCKED"
        assert body["user_sentences"] and 0 < body["details"]["retry_after_sec"] <= 15 * 60
        # 대소문자를 바꿔도 같은 아이디로 센다
        assert _login(client, login_id.upper(), "wrong").status_code == 429
    finally:
        _clear(login_id)


def test_success_resets_failure_count(client):
    try:
        for _ in range(ADMIN_LOGIN_MAX_FAILS - 1):
            assert _login(client, "mart", "wrong").status_code == 401
        assert _login(client, "mart", "mart1234").status_code == 200
        # 초기화됐으므로 다시 4번 틀려도 아직 잠기지 않는다
        for _ in range(ADMIN_LOGIN_MAX_FAILS - 1):
            assert _login(client, "mart", "wrong").status_code == 401
        assert _login(client, "mart", "mart1234").status_code == 200
    finally:
        _clear("mart")
