"""BE-060 — 복지 혜택 자동 갱신 스케줄러.
scripts/refresh_welfare_yeongam.sh의 원칙(수집 실패 시 그 자리에서 멈추고 DB는 손대지 않는다)을
스케줄러(app/core/welfare_refresher.py)가 그대로 지키는지 확인한다. 이 환경엔
DATA_GO_KR_SERVICE_KEY가 없어서 수집은 항상 실패하므로, "실패해도 안전하게 멈추는지"를
그대로 재현해서 확인할 수 있다(모킹 없이 실제 실패 경로)."""
from sqlalchemy import select

from app.core.app_config import DEFAULTS, get_config_bool, get_config_int
from app.core.welfare_refresher import refresh_welfare_once
from app.models.mvp import WelfareProgram
from tests.conftest import db_run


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
