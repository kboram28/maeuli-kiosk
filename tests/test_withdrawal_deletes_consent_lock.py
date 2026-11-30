"""BE-053 공백 메움 — 탈퇴하면 Consent(동의 기록)·DeviceMemberLock(로그인 실패 기록)도
완전히 삭제되는지 확인한다(PM·Data 결정 261112: 둘 다 완전 삭제 대상에 포함)."""
import uuid
from datetime import datetime, timezone

from app.models.mvp import AuditLog, Consent, DeviceMemberLock, KioskSession
from tests.conftest import KIOSK, db_run


def test_withdrawal_deletes_consent_and_device_lock(client):
    phone = f"0190{uuid.uuid4().hex[:7]}"
    reg_session = client.post("/sessions", json={}, headers=KIOSK).json()
    session_id = reg_session["session_id"]
    h = {**KIOSK, "Authorization": "Bearer " + reg_session["session_token"]}

    reg = client.post(f"/sessions/{session_id}/member-registration", json={
        "name": "탈퇴시험", "birth_date": "1990-01-01", "phone": phone, "pin": "1357",
    }, headers=h)
    assert reg.status_code == 201, reg.text
    member_id = uuid.UUID(reg.json()["member_id"])

    async def seed(s):
        row = await s.get(KioskSession, uuid.UUID(session_id))
        s.add(Consent(member_id=member_id, purpose="sms", agreed=True,
                      agreed_at=datetime.now(timezone.utc), source="kiosk"))
        s.add(DeviceMemberLock(device_id=row.device_id, member_id=member_id, failed_count=2))
        await s.commit()
    db_run(seed)

    async def count_rows(s):
        from sqlalchemy import select
        c1 = (await s.execute(select(Consent).where(Consent.member_id == member_id))).scalars().all()
        c2 = (await s.execute(select(DeviceMemberLock).where(DeviceMemberLock.member_id == member_id))).scalars().all()
        return len(c1), len(c2)
    assert db_run(count_rows) == (1, 1)

    r = client.post(f"/sessions/{session_id}/identity/withdrawal", json={"confirmed": True}, headers=h)
    assert r.status_code == 200, r.text
    assert r.json()["withdrawn"] is True

    assert db_run(count_rows) == (0, 0)


def test_withdrawal_deletes_category_value_audit_but_keeps_other_audit(client):
    """BE-G5-02 — 소득·가구 등 11종 분류 변경 이력(audit_log.detail에 실제 값 평문 저장)은
    탈퇴 시 삭제하되(PM 확정 261130), 로그인 등 개인정보 없는 일반 audit_log는 그대로 둔다."""
    phone = f"0190{uuid.uuid4().hex[:7]}"
    reg_session = client.post("/sessions", json={}, headers=KIOSK).json()
    session_id = reg_session["session_id"]
    h = {**KIOSK, "Authorization": "Bearer " + reg_session["session_token"]}

    reg = client.post(f"/sessions/{session_id}/member-registration", json={
        "name": "탈퇴시험2", "birth_date": "1990-01-01", "phone": phone, "pin": "1357",
    }, headers=h)
    assert reg.status_code == 201, reg.text
    member_id = uuid.UUID(reg.json()["member_id"])

    async def seed(s):
        s.add(AuditLog(audit_log_id=uuid.uuid4(), stage="SAVE", actor_type="MEMBER", result="SUCCESS",
                       member_id=member_id, target_type="member_category_value", target_id="income:amount",
                       detail="KNOWN(연 1200만원) → KNOWN(연 800만원)"))
        s.add(AuditLog(audit_log_id=uuid.uuid4(), stage="SAVE", actor_type="MEMBER", result="SUCCESS",
                       member_id=member_id, target_type="kiosk_session", target_id=session_id))
        await s.commit()
    db_run(seed)

    async def count_rows(s):
        from sqlalchemy import select
        cat = (await s.execute(select(AuditLog).where(
            AuditLog.member_id == member_id, AuditLog.target_type == "member_category_value"))).scalars().all()
        other = (await s.execute(select(AuditLog).where(
            AuditLog.member_id == member_id, AuditLog.target_type == "kiosk_session"))).scalars().all()
        return len(cat), len(other)
    assert db_run(count_rows) == (1, 1)

    r = client.post(f"/sessions/{session_id}/identity/withdrawal", json={"confirmed": True}, headers=h)
    assert r.status_code == 200, r.text

    cat_after, other_after = db_run(count_rows)
    assert cat_after == 0  # 소득·가구 등 실제 값이 담긴 이력은 삭제됨
    assert other_after >= 1  # 탈퇴 자체의 audit_log 기록이 더해져도 최소 1건(기존 kiosk_session 로그) 유지
