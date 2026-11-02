"""제작자(DEVELOPER) 역할 + 계정·권한 관리 API. [백엔드 추가] 261102.

시험 계정 dev/dev1234 는 scripts/seed_admin.py 로 만든다.
"""
import uuid

from sqlalchemy import delete

from app.models.mvp import AccountVillage, AdminAccount, AuditLog
from tests.conftest import db_run
from tests.test_admin_audit_logs import admin_token


def auth(token):
    return {"Authorization": f"Bearer {token}"}


def test_developer_permissions_cover_all_menus(client):
    perms = client.get("/admin/me/permissions", headers=auth(admin_token(client, "dev", "dev1234"))).json()
    assert perms["role"] == {"code": "DEVELOPER", "label": "제작자"}
    for menu in ("members", "market_dashboard", "equipment_dashboard", "help_schedule", "accounts"):
        assert menu in perms["menus"]
    assert "account_manage" in perms["actions"]


def test_developer_passes_every_role_gate(client):
    headers = auth(admin_token(client, "dev", "dev1234"))
    for path in ("/admin/audit-logs", "/admin/members", "/admin/kiosk-devices", "/admin/market/visits",
                 "/admin/equipment/requests", "/admin/help-requests"):
        r = client.get(path, headers=headers)
        assert r.status_code == 200, (path, r.text)


def test_developer_sees_all_villages(client):
    dev = client.get("/admin/villages", headers=auth(admin_token(client, "dev", "dev1234"))).json()["items"]
    head = client.get("/admin/villages", headers=auth(admin_token(client, "head", "head1234"))).json()["items"]
    assert {v["village_id"] for v in head} <= {v["village_id"] for v in dev}


def test_other_roles_cannot_manage_accounts(client):
    r = client.get("/admin/accounts", headers=auth(admin_token(client)))
    assert r.status_code == 403 and r.json()["error_code"] == "PERMISSION_DENIED"


def test_create_update_disable_account(client):
    headers = auth(admin_token(client, "dev", "dev1234"))
    villages = client.get("/admin/villages", headers=headers).json()["items"]
    login_id = f"t-{uuid.uuid4().hex[:8]}"

    # 담당 범위 없이 이장님을 만들면 400
    r = client.post("/admin/accounts", headers=headers,
                    json={"login_id": login_id, "password": "pw1234", "role": "VILLAGE_HEAD"})
    assert r.status_code == 400 and r.json()["error_code"] == "VALIDATION_FAILED"

    try:
        _create_update_disable(client, headers, villages, login_id)
    finally:
        async def cleanup(s):
            ids = [a.account_id for a in (await s.execute(
                AdminAccount.__table__.select().where(AdminAccount.login_id == login_id))).all()]
            # 시험 계정이 로그인하며 남긴 감사 로그도 지운다 (audit_log → admin_account 외래 키)
            await s.execute(delete(AuditLog).where(AuditLog.account_id.in_(ids or [uuid.uuid4()])))
            await s.execute(delete(AccountVillage).where(AccountVillage.account_id.in_(ids or [uuid.uuid4()])))
            await s.execute(delete(AdminAccount).where(AdminAccount.account_id.in_(ids or [uuid.uuid4()])))
            await s.commit()
        db_run(cleanup)


def _create_update_disable(client, headers, villages, login_id):
    r = client.post("/admin/accounts", headers=headers, json={
        "login_id": login_id, "password": "pw1234", "role": "VILLAGE_HEAD", "display_name": "시험 이장님",
        "village_ids": [villages[0]["village_id"]]})
    assert r.status_code == 201, r.text
    account_id = r.json()["account_id"]

    r = client.post("/admin/accounts", headers=headers,
                    json={"login_id": login_id, "password": "x", "role": "DEVELOPER"})
    assert r.status_code == 409 and r.json()["error_code"] == "LOGIN_ID_TAKEN"

    items = {a["account_id"]: a for a in client.get("/admin/accounts", headers=headers).json()["items"]}
    assert items[account_id]["village_ids"] == [villages[0]["village_id"]]

    # 새 계정으로 로그인 → 마트 담당자로 바꾸면 토큰이 지워진다
    new_token = admin_token(client, login_id, "pw1234")
    r = client.patch(f"/admin/accounts/{account_id}", headers=headers, json={
        "role": "MART_STAFF", "mart_id": "MART-001", "village_ids": [], "region_code": None,
        "equipment_site_id": None})
    assert r.status_code == 200, r.text
    assert client.get("/admin/me/permissions", headers=auth(new_token)).status_code == 401

    items = {a["account_id"]: a for a in client.get("/admin/accounts", headers=headers).json()["items"]}
    assert items[account_id]["role"] == "MART_STAFF" and items[account_id]["mart_id"] == "MART-001"
    assert items[account_id]["village_ids"] == []

    # 사용 중지하면 로그인이 막힌다
    r = client.patch(f"/admin/accounts/{account_id}", headers=headers, json={"is_active": False})
    assert r.status_code == 200, r.text
    r = client.post("/admin/auth/sessions", json={"login_id": login_id, "password": "pw1234"})
    assert r.status_code == 403 and r.json()["error_code"] == "ACCOUNT_DISABLED"


def test_developer_cannot_lock_self_out(client):
    headers = auth(admin_token(client, "dev", "dev1234"))
    me = next(a for a in client.get("/admin/accounts", headers=headers).json()["items"] if a["login_id"] == "dev")
    r = client.patch(f"/admin/accounts/{me['account_id']}", headers=headers, json={"is_active": False})
    assert r.status_code == 409 and r.json()["error_code"] == "SELF_LOCKOUT"
    r = client.patch(f"/admin/accounts/{me['account_id']}", headers=headers,
                     json={"role": "LOCAL_GOV", "region_code": "00000"})
    assert r.status_code == 409 and r.json()["error_code"] == "SELF_LOCKOUT"


def test_unknown_account_is_404(client):
    headers = auth(admin_token(client, "dev", "dev1234"))
    r = client.patch(f"/admin/accounts/{uuid.uuid4()}", headers=headers, json={"is_active": True})
    assert r.status_code == 404


def test_developer_reads_are_audited(client):
    headers = auth(admin_token(client, "dev", "dev1234"))
    marker = uuid.uuid4().hex[:8]
    assert client.get("/admin/members", params={"keyword": marker}, headers=headers).status_code == 200
    logs = client.get("/admin/audit-logs", params={"target_type": "admin_api", "target_id": "/api/admin/members"},
                      headers=headers).json()["items"]
    assert any(l["stage"] == "ACCESS" and marker in (l["detail"] or "") for l in logs)



def test_other_roles_reads_are_not_access_logged(client):
    client.get("/admin/me/permissions", headers=auth(admin_token(client)))
    dev = auth(admin_token(client, "dev", "dev1234"))
    gov = next(a for a in client.get("/admin/accounts", headers=dev).json()["items"] if a["login_id"] == "admin")
    logs = client.get("/admin/audit-logs", params={"account_id": gov["account_id"], "target_type": "admin_api"},
                      headers=dev).json()["items"]
    assert logs == []
