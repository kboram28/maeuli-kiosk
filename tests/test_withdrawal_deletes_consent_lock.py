"""BE-053 공백 메움 — 탈퇴하면 Consent(동의 기록)·DeviceMemberLock(로그인 실패 기록)도
완전히 삭제되는지 확인한다(PM·Data 결정 261112: 둘 다 완전 삭제 대상에 포함)."""
import uuid
from datetime import datetime, timezone

from app.models.mvp import Consent, DeviceMemberLock, KioskSession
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
