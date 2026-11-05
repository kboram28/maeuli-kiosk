"""API-MKT-13·14 POST·PATCH /admin/market/visits — 회차 만들기·수정.
[백엔드 추가] 261105 — BE-038: 지금까지 회차(방문 일정)는 시드 스크립트로만 만들 수 있었다.
마트 담당자가 직접 회차(마을별)와 요청 마감을 만들고 고칠 수 있는지 확인한다."""
import uuid
from datetime import datetime, timedelta, timezone

from app.models.mvp import MarketVisit
from tests.conftest import db_run

VILLAGE_ID = "00000000-0000-0000-0000-00000000a001"


def admin_token(client, login_id="mart", password="mart1234"):
    r = client.post("/admin/auth/sessions", json={"login_id": login_id, "password": password})
    assert r.status_code == 200, r.text
    return r.json()["admin_token"]


def _cleanup(visit_ids: list[str]):
    async def f(s):
        for vid in visit_ids:
            row = await s.get(MarketVisit, vid)
            if row is not None:
                await s.delete(row)
        await s.commit()
    db_run(f)


def test_mart_staff_creates_visit_with_deadline(client):
    token = admin_token(client)
    deadline = datetime.now(timezone.utc) + timedelta(days=2)
    r = client.post("/admin/market/visits", headers={"Authorization": f"Bearer {token}"}, json={
        "mart_id": "MART-001", "mart_name": "시험마트", "village_ids": [VILLAGE_ID],
        "visit_date": (datetime.now(timezone.utc).date() + timedelta(days=3)).isoformat(),
        "arrival_time_text": "오전 10시경 마을회관 앞", "order_deadline_at": deadline.isoformat(),
    })
    assert r.status_code == 200, r.text
    body = r.json()
    assert len(body["visits"]) == 1
    visit = body["visits"][0]
    assert visit["village_id"] == VILLAGE_ID
    assert visit["status"]["code"] == "OPEN"
    assert visit["mart_name"] == "시험마트"
    visit_ids = [visit["visit_id"]]
    try:
        # 목록 조회에도 바로 나와야 한다
        r2 = client.get("/admin/market/visits", headers={"Authorization": f"Bearer {token}"})
        assert r2.status_code == 200, r2.text
        assert any(v["visit_id"] == visit["visit_id"] for v in r2.json()["visits"])
    finally:
        _cleanup(visit_ids)


def test_create_visit_rejects_other_mart(client):
    token = admin_token(client)
    deadline = datetime.now(timezone.utc) + timedelta(days=2)
    r = client.post("/admin/market/visits", headers={"Authorization": f"Bearer {token}"}, json={
        "mart_id": "MART-OTHER", "village_ids": [VILLAGE_ID],
        "visit_date": (datetime.now(timezone.utc).date() + timedelta(days=3)).isoformat(),
        "order_deadline_at": deadline.isoformat(),
    })
    assert r.status_code == 403, r.text


def test_create_visit_rejects_past_deadline(client):
    token = admin_token(client)
    past = datetime.now(timezone.utc) - timedelta(hours=1)
    r = client.post("/admin/market/visits", headers={"Authorization": f"Bearer {token}"}, json={
        "mart_id": "MART-001", "village_ids": [VILLAGE_ID],
        "visit_date": (datetime.now(timezone.utc).date() + timedelta(days=3)).isoformat(),
        "order_deadline_at": past.isoformat(),
    })
    assert r.status_code == 422, r.text


def test_create_visit_rejects_unknown_village(client):
    token = admin_token(client)
    deadline = datetime.now(timezone.utc) + timedelta(days=2)
    r = client.post("/admin/market/visits", headers={"Authorization": f"Bearer {token}"}, json={
        "mart_id": "MART-001", "village_ids": [str(uuid.uuid4())],
        "visit_date": (datetime.now(timezone.utc).date() + timedelta(days=3)).isoformat(),
        "order_deadline_at": deadline.isoformat(),
    })
    assert r.status_code == 404, r.text


def test_patch_visit_updates_deadline_and_cancels(client):
    token = admin_token(client)
    deadline = datetime.now(timezone.utc) + timedelta(days=2)
    r = client.post("/admin/market/visits", headers={"Authorization": f"Bearer {token}"}, json={
        "mart_id": "MART-001", "village_ids": [VILLAGE_ID],
        "visit_date": (datetime.now(timezone.utc).date() + timedelta(days=3)).isoformat(),
        "order_deadline_at": deadline.isoformat(),
    })
    visit_id = r.json()["visits"][0]["visit_id"]
    try:
        new_deadline = datetime.now(timezone.utc) + timedelta(days=5)
        r2 = client.patch(f"/admin/market/visits/{visit_id}",
                          headers={"Authorization": f"Bearer {token}"},
                          json={"order_deadline_at": new_deadline.isoformat()})
        assert r2.status_code == 200, r2.text
        assert r2.json()["status"]["code"] == "OPEN"

        r3 = client.patch(f"/admin/market/visits/{visit_id}",
                          headers={"Authorization": f"Bearer {token}"},
                          json={"visit_status": "CANCELLED", "cancel_reason": "우천으로 방문 취소"})
        assert r3.status_code == 200, r3.text
        assert r3.json()["status"]["code"] == "CANCELLED"
    finally:
        _cleanup([visit_id])


def test_patch_visit_cancel_requires_reason(client):
    token = admin_token(client)
    deadline = datetime.now(timezone.utc) + timedelta(days=2)
    r = client.post("/admin/market/visits", headers={"Authorization": f"Bearer {token}"}, json={
        "mart_id": "MART-001", "village_ids": [VILLAGE_ID],
        "visit_date": (datetime.now(timezone.utc).date() + timedelta(days=3)).isoformat(),
        "order_deadline_at": deadline.isoformat(),
    })
    visit_id = r.json()["visits"][0]["visit_id"]
    try:
        r2 = client.patch(f"/admin/market/visits/{visit_id}",
                          headers={"Authorization": f"Bearer {token}"},
                          json={"visit_status": "CANCELLED"})
        assert r2.status_code == 400, r2.text
    finally:
        _cleanup([visit_id])
