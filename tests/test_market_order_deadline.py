"""BE-056 — 장터 만료(ORDER_DEADLINE_PASSED) 경로 확인.
[백엔드 추가] 261103 — 자동화 테스트가 없던 걸 발견해서 추가. 공유 dev 데이터를 건드리지 않도록
전용 가상 마을·방문 일정을 만들어 격리 상태로 재현하고 끝나면 지운다."""
import uuid
from datetime import date, datetime, timedelta, timezone

import pytest

from app.api.market import deadline_passed, open_visit_for
from app.core.errors import AppError
from app.models.mvp import MarketVisit
from tests.conftest import db_run


def _make_expired_open_visit(visit_id: str, village_id: str):
    async def f(s):
        now = datetime.now(timezone.utc)
        s.add(MarketVisit(
            visit_id=visit_id, village_id=village_id, visit_date=date.today(),
            arrival_time_text="테스트", visit_status="OPEN",
            order_deadline_at=now - timedelta(hours=1), created_at=now))
        await s.commit()
    db_run(f)


def _cleanup(visit_id: str):
    async def f(s):
        row = await s.get(MarketVisit, visit_id)
        if row is not None:
            await s.delete(row)
            await s.commit()
    db_run(f)


def test_order_deadline_passed_when_no_other_open_visit():
    visit_id = f"be056_test_{uuid.uuid4().hex[:8]}"
    village_id = f"be056_test_village_{uuid.uuid4().hex[:8]}"   # 다른 OPEN 방문이 없는 전용 가상 마을
    _make_expired_open_visit(visit_id, village_id)
    try:
        async def check(s):
            with pytest.raises(AppError) as exc_info:
                await open_visit_for(s, visit_id, None)   # village_id=None → 이 방문 자체의 마을로 다음 방문 탐색
            assert exc_info.value.error_code == "ORDER_DEADLINE_PASSED"
            assert exc_info.value.status_code == 409
        db_run(check)
    finally:
        _cleanup(visit_id)
