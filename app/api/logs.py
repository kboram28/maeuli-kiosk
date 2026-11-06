# 백엔드 담당 로그
"""POST /api/logs — 프론트 로그 수집 (Front 회신 261106, "BE회신.md" 기준).

프론트가 화면 전환·클릭·API 호출·오류를 모아 5초마다(또는 20건) 보내면, 받은 시각(server_time)을
붙여 logs/frontend/frontend_YYYYMMDD.jsonl 에 한 줄씩 이어 쓴다. 세션 시작 전 화면(카메라 인식)·
관리자 화면에서도 보내므로 X-Kiosk-Key 만 확인하고(Authorization 은 보지 않는다), 로그 내용 자체는
프론트가 이미 개인정보를 뺀 것을 그대로 믿는다(여기서 추가로 가리지 않는다).
"""
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

from fastapi import APIRouter, Depends, Request, Response

from app.core.errors import AppError
from app.core.kiosk import get_device
from app.core.redis_client import redis_client
from app.models import KioskDevice

router = APIRouter(tags=["logs"])

KST = timezone(timedelta(hours=9))
LOG_DIR = Path(__file__).resolve().parents[2] / "logs" / "frontend"

_MAX_BODY_BYTES = 64 * 1024
_MAX_ITEMS = 500
_RATE_LIMIT_PER_MIN = 60


def _rate_key(device_id) -> str:
    return f"frontend_log_rate:{device_id}"


async def _check_rate_limit(device_id) -> None:
    """같은 단말 키로 1분에 60회 넘게 보내면 429 (Front 요청 2번)."""
    key = _rate_key(device_id)
    n = await redis_client.incr(key)
    if n == 1:
        await redis_client.expire(key, 60)
    if n > _RATE_LIMIT_PER_MIN:
        raise AppError("RATE_LIMITED", 429, "프론트 로그 전송이 너무 잦음", "retry")


def _append(record: dict) -> None:
    LOG_DIR.mkdir(parents=True, exist_ok=True)
    day = datetime.now(KST).strftime("%Y%m%d")  # KST 자정에 파일이 넘어간다
    path = LOG_DIR / f"frontend_{day}.jsonl"
    with path.open("a", encoding="utf-8") as f:
        f.write(json.dumps(record, ensure_ascii=False, default=str) + "\n")


@router.post("/logs", status_code=204, summary="프론트 로그 수집")
async def ingest_frontend_logs(request: Request, device: KioskDevice = Depends(get_device)) -> Response:
    await _check_rate_limit(device.device_id)

    body = await request.body()
    if len(body) > _MAX_BODY_BYTES:
        raise AppError("PAYLOAD_TOO_LARGE", 413, "로그 묶음이 너무 큼(64KB 초과)", "none")

    try:
        entries = json.loads(body)["logs"]
        if not isinstance(entries, list):
            raise ValueError
    except Exception:
        raise AppError("VALIDATION_FAILED", 400, "로그 형식 오류(logs 배열 필요)", "none")

    if len(entries) > _MAX_ITEMS:
        raise AppError("PAYLOAD_TOO_LARGE", 413, "로그 건수가 너무 많음(500건 초과)", "none")

    server_time = datetime.now(KST).strftime("%Y-%m-%d %H:%M:%S.%f")[:-3]  # BE [http] 줄과 같은 형식(시간대 표시 없음)
    for entry in entries:
        if isinstance(entry, dict):
            _append({**entry, "server_time": server_time})

    return Response(status_code=204)
