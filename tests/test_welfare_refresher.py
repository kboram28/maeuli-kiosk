"""BE-060 — 복지 혜택 자동 갱신 스케줄러.
scripts/refresh_welfare_yeongam.sh의 원칙(수집 실패 시 그 자리에서 멈추고 DB는 손대지 않는다)을
스케줄러(app/core/welfare_refresher.py)가 그대로 지키는지 확인한다. API 키가 없는 환경에선
수집이 항상 실패하므로, "실패해도 안전하게 멈추는지"를 그대로 재현해서 확인할 수 있다
(모킹 없이 실제 실패 경로). [백엔드 수정] 261119 — 8002처럼 실제 키가 설정된 환경에서는
수집이 성공해버려 이 전제가 성립하지 않으므로 건너뛴다."""
import asyncio
import os

import pytest
from sqlalchemy import select

from app.core import welfare_refresher
from app.core.app_config import DEFAULTS, get_config_bool, get_config_int
from app.core.welfare_refresher import refresh_welfare_once
from app.models.mvp import WelfareProgram
from tests.conftest import db_run

_HAS_WELFARE_API_KEY = any(
    os.environ.get(k) for k in ("DATA_GO_KR_SERVICE_KEY", "BOKJIRO_SERVICE_KEY", "GOV24_SERVICE_KEY")
)


@pytest.mark.skipif(_HAS_WELFARE_API_KEY, reason="이 환경엔 실제 복지 API 키가 설정돼 있어 수집이 성공한다")
def test_refresh_once_stops_safely_without_api_key():
    """DATA_GO_KR_SERVICE_KEY가 없는 이 환경에서는 수집이 실패해야 하고,
    실패하면 구조화·DB 반영까지 가지 않고 False를 돌려줘야 한다(예외로 죽지 않음)."""
    async def before(s):
        return (await s.execute(select(WelfareProgram.program_id))).scalars().all()
    before_ids = db_run(before)

    async def run(s):
        return await refresh_welfare_once()
    result = db_run(run)

    assert result is False   # 수집 실패 → 중단

    async def after(s):
        return (await s.execute(select(WelfareProgram.program_id))).scalars().all()
    after_ids = db_run(after)
    assert after_ids == before_ids   # DB는 건드리지 않았다


def test_refresh_config_defaults_exist():
    assert DEFAULTS["welfare.refresh_enabled"] == "true"
    assert DEFAULTS["welfare.refresh_interval_hours"] == "24"

    async def f(s):
        return await get_config_bool(s, "welfare.refresh_enabled"), \
            await get_config_int(s, "welfare.refresh_interval_hours")
    enabled, hours = db_run(f)
    assert enabled is True
    assert hours == 24


def test_refresh_loop_survives_config_read_failure(monkeypatch):
    """BE-060 회귀 테스트 — 설정 읽기(get_config_bool) 자체가 예외로 실패해도 루프(백그라운드 태스크)가
    죽지 않고 다음 주기를 시도해야 한다(수정 전에는 try 밖에 있어서 여기서 터지면 루프가 그대로 끝났다)."""
    calls = []

    async def boom(db, key):
        calls.append(key)
        raise RuntimeError("설정 읽기 실패(재현)")

    async def fast_sleep(_seconds):
        if len(calls) >= 2:   # 두 번째 주기 시도까지 확인했으면 루프를 멈춘다
            raise asyncio.CancelledError

    monkeypatch.setattr(welfare_refresher, "get_config_bool", boom)
    monkeypatch.setattr(welfare_refresher.asyncio, "sleep", fast_sleep)

    async def run():
        with pytest.raises(asyncio.CancelledError):
            await welfare_refresher.welfare_refresh_loop()
    asyncio.run(run())

    assert len(calls) >= 2   # 첫 실패 뒤에도 루프가 죽지 않고 다음 주기 설정 읽기를 또 시도했다
