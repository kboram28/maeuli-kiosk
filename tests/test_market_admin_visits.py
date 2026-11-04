"""API-MKT-08 GET /admin/market/visits — arrival_time_text·order_deadline_at.
[백엔드 추가] 261104 — Front 요청(FE): 마트 준비 게시판(MB-01~03)의 「받는 곳·시간」
「요청 마감」 칸·「마감 뒤 넘어온 주문」 띠가 이 두 필드를 그대로 쓴다."""
import uuid
from datetime import date, datetime, timedelta, timezone

from app.core.time import to_kst_iso
from app.models.mvp import MarketVisit
from tests.conftest import db_run


def admin_token(client, login_id="mart", password="mart1234"):
    r = client.post("/admin/auth/sessions", json={"login_id": login_id, "password": password})
    assert r.status_code == 200, r.text
    return r.json()["admin_token"]


def _make_visit(mart_id: str, arrival_time_text: str, deadline: datetime) -> str:
    visit_id = f"be_mkt08_test_{uuid.uuid4().hex[:8]}"

    async def f(s):
        s.add(MarketVisit(
            visit_id=visit_id, mart_id=mart_id, visit_date=date.today() + timedelta(days=1),
            arrival_time_text=arrival_time_text, visit_status="OPEN",
            order_deadline_at=deadline, created_at=datetime.now(timezone.utc)))
        await s.commit()
    db_run(f)
    return visit_id


def _cleanup(visit_id: str):
    async def f(s):
        row = await s.get(MarketVisit, visit_id)
        if row is not None:
            await s.delete(row)
            await s.commit()
    db_run(f)


def test_visit_list_includes_arrival_time_and_deadline(client):
    deadline = datetime.now(timezone.utc) + timedelta(hours=5)
    visit_id = _make_visit("MART-001", "오전 10시경 마을회관 앞 도착 예정", deadline)
    try:
        token = admin_token(client)
        r = client.get("/admin/market/visits", headers={"Authorization": f"Bearer {token}"})
        assert r.status_code == 200, r.text
        item = next(v for v in r.json()["visits"] if v["visit_id"] == visit_id)
        assert item["arrival_time_text"] == "오전 10시경 마을회관 앞 도착 예정"
        assert item["order_deadline_at"] == to_kst_iso(deadline)
    finally:
        _cleanup(visit_id)


def test_visit_list_allows_null_arrival_time_text(client):
    # order_deadline_at은 DB에서 NOT NULL이라 항상 값이 있고, arrival_time_text만 비워질 수 있다
    deadline = datetime.now(timezone.utc) + timedelta(hours=5)
    visit_id = _make_visit("MART-001", None, deadline)
    try:
        token = admin_token(client)
        r = client.get("/admin/market/visits", headers={"Authorization": f"Bearer {token}"})
        assert r.status_code == 200, r.text
        item = next(v for v in r.json()["visits"] if v["visit_id"] == visit_id)
        assert item["arrival_time_text"] is None
        assert item["order_deadline_at"] == to_kst_iso(deadline)
    finally:
        _cleanup(visit_id)
