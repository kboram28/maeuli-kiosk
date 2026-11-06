"""POST /api/logs — 프론트 로그 수집 (app/api/logs.py). Front 회신(BE회신.md) 기준 동작을 확인한다.
테스트가 실제 서버에 HTTP 로 붙으므로(tests/conftest.py), 저장 확인도 같은 컨테이너의 실제
logs/frontend/ 파일을 직접 읽어서 한다(서버 프로세스 쪽 LOG_DIR 를 monkeypatch 할 수 없음)."""
import json
import uuid

from app.api.logs import LOG_DIR
from app.core.config import settings
from tests.conftest import KIOSK, db_run


def _clear_rate_limit():
    """db_run과 같은 이유(새 이벤트 루프)로, 전역 redis_client를 재사용하지 않고 그때그때
    새 연결을 만들어 쓰고 닫는다(tests/test_be064_remaining_paths.py _redis_op 참고)."""
    import redis.asyncio as aioredis

    async def f(s):
        r = aioredis.from_url(settings.redis_url, decode_responses=True)
        try:
            await r.delete("frontend_log_rate:00000000-0000-0000-0000-000000000001")
        finally:
            await r.aclose()
    db_run(f)


def test_valid_batch_is_accepted_and_written(client):
    _clear_rate_limit()
    marker = uuid.uuid4().hex
    r = client.post("/logs", headers=KIOSK, json={"logs": [
        {"client_time": "2026-11-06 17:00:00.000", "level": "INFO", "type": "screen",
         "session_id": "s-abcd1234", "app": "kiosk", "screen": "D-00", "marker": marker},
    ]})
    assert r.status_code == 204
    files = sorted(LOG_DIR.glob("frontend_*.jsonl"))
    assert files   # 오늘 날짜 파일이 적어도 하나 있어야 함
    lines = [json.loads(line) for f in files for line in f.read_text(encoding="utf-8").splitlines()]
    record = next(rec for rec in lines if rec.get("marker") == marker)
    assert record["screen"] == "D-00"
    assert "server_time" in record   # 받은 시각을 붙여야 한다 (Front 요청 "저장" 2번)


def test_missing_kiosk_key_is_rejected(client):
    _clear_rate_limit()
    r = client.post("/logs", json={"logs": []})
    assert r.status_code == 401
    assert r.json()["error_code"] == "DEVICE_UNAUTHORIZED"


def test_too_many_items_is_413(client):
    _clear_rate_limit()
    r = client.post("/logs", headers=KIOSK, json={"logs": [{"type": "click"}] * 501})
    assert r.status_code == 413


def test_bad_shape_is_400(client):
    _clear_rate_limit()
    r = client.post("/logs", headers=KIOSK, json={"not_logs": []})
    assert r.status_code == 400


def test_over_60_per_minute_is_429(client):
    _clear_rate_limit()
    last = None
    for _ in range(61):
        last = client.post("/logs", headers=KIOSK, json={"logs": []})
    assert last.status_code == 429
    assert last.json()["error_code"] == "RATE_LIMITED"
