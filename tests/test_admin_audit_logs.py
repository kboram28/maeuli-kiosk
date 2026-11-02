"""API-LOG-01 GET /admin/audit-logs — 감사 로그 조회. [백엔드 추가] 261102."""
import httpx

from tests.conftest import BASE, KIM, KIOSK, PARK, Kiosk


def admin_token(client, login_id="admin", password="admin1234"):
    r = client.post("/admin/auth/sessions", json={"login_id": login_id, "password": password})
    assert r.status_code == 200, r.text
    return r.json()["admin_token"]


def test_local_gov_can_list_audit_logs(client):
    token = admin_token(client)
    r = client.get("/admin/audit-logs", headers={"Authorization": f"Bearer {token}"})
    assert r.status_code == 200, r.text
    body = r.json()
    assert "items" in body and isinstance(body["items"], list)


def test_other_roles_are_denied(client):
    token = admin_token(client, "mart", "mart1234")
    r = client.get("/admin/audit-logs", headers={"Authorization": f"Bearer {token}"})
    assert r.status_code == 403 and r.json()["error_code"] == "PERMISSION_DENIED"


def test_filter_by_target_finds_the_save(client, kiosk):
    k = kiosk(PARK)
    r = k.put("/me/category-values", json={"category_code": "farming", "field_code": "is_farmer",
                                           "value": "true", "value_status": "KNOWN"})
    assert r.status_code == 200, r.text

    token = admin_token(client)
    body = client.get("/admin/audit-logs", params={"target_type": "member_category_value",
                                                    "target_id": "farming:is_farmer"},
                      headers={"Authorization": f"Bearer {token}"}).json()
    assert body["items"] and body["items"][0]["result"] == "SUCCESS"


def test_pagination_cursor_moves_forward(client):
    token = admin_token(client)
    headers = {"Authorization": f"Bearer {token}"}
    page1 = client.get("/admin/audit-logs", params={"limit": 1}, headers=headers).json()
    assert len(page1["items"]) == 1
    if page1["next_cursor"]:
        page2 = client.get("/admin/audit-logs", params={"limit": 1, "cursor": page1["next_cursor"]},
                           headers=headers).json()
        assert page2["items"][0]["audit_log_id"] != page1["items"][0]["audit_log_id"]


def test_no_token_is_rejected(client):
    r = client.get("/admin/audit-logs")
    assert r.status_code == 401
