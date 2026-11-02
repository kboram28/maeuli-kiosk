"""API-INF-10 PUT /me/category-values — 보호 정보 차단, KNOWN 아닌데 값 저장 거부, 감사 로그."""
import uuid
from datetime import datetime, timezone

from sqlalchemy import select

from app.models.mvp import AuditLog, MemberCategoryValue
from tests.conftest import KIM, PARK, db_run, member_id


def put(k, **body):
    return k.put("/me/category-values", json=body)


def test_special_protection_is_denied(kiosk):
    r = put(kiosk(KIM), category_code="special_protection", field_code="disability_registered",
           value="true", value_status="KNOWN")
    assert r.status_code == 403, r.text
    assert r.json()["error_code"] == "PROTECTED_FIELD_DENIED"


def test_known_without_value_is_rejected(kiosk):
    r = put(kiosk(KIM), category_code="household", field_code="lives_alone", value_status="KNOWN")
    assert r.status_code == 400 and r.json()["error_code"] == "VALIDATION_FAILED"


def test_not_known_with_value_is_rejected(kiosk):
    r = put(kiosk(KIM), category_code="household", field_code="lives_alone",
           value="true", value_status="UNKNOWN")
    assert r.status_code == 400 and r.json()["error_code"] == "VALIDATION_FAILED"


def test_normal_save_succeeds_and_is_audited(kiosk):
    mid = member_id(KIM)
    r = put(kiosk(KIM), category_code="farming", field_code="is_farmer", value="true", value_status="KNOWN")
    assert r.status_code == 200, r.text
    assert r.json()["value"] == "true"

    async def last_audit(s):
        rows = (await s.execute(
            select(AuditLog).where(AuditLog.target_type == "member_category_value",
                                   AuditLog.member_id == uuid.UUID(mid))
            .order_by(AuditLog.occurred_at.desc()))).scalars().all()
        return rows[0] if rows else None

    row = db_run(last_audit)
    assert row is not None and row.result == "SUCCESS" and row.target_id == "farming:is_farmer"


def test_overwrite_records_old_and_new_value_in_audit_detail(kiosk):
    """PM 결정(변경 이력): 값을 다시 입력하면 감사 로그에 이전 값 → 새 값이 남아야 한다."""
    mid = member_id(KIM)
    k = kiosk(KIM)
    put(k, category_code="farming", field_code="is_farmer", value="true", value_status="KNOWN")
    put(k, category_code="farming", field_code="is_farmer", value="false", value_status="KNOWN")

    async def last_audit(s):
        rows = (await s.execute(
            select(AuditLog).where(AuditLog.target_type == "member_category_value",
                                   AuditLog.member_id == uuid.UUID(mid),
                                   AuditLog.target_id == "farming:is_farmer")
            .order_by(AuditLog.occurred_at.desc()))).scalars().all()
        return rows[0] if rows else None

    row = db_run(last_audit)
    assert row is not None and row.detail is not None
    assert "true" in row.detail and "false" in row.detail


def test_existing_protected_row_cannot_be_overwritten(kiosk):
    """지자체가 넣어 is_protected=True 인 행은 키오스크 PUT 으로 덮어쓸 수 없다."""
    mid = member_id(PARK)

    async def seed(s):
        row = await s.get(MemberCategoryValue, (uuid.UUID(mid), "housing", "is_owner"))
        if row is None:
            s.add(MemberCategoryValue(member_id=uuid.UUID(mid), category_code="housing",
                                      field_code="is_owner", value="false", value_status="KNOWN",
                                      source="담당자 확인", is_protected=True,
                                      last_confirmed_at=datetime.now(timezone.utc)))
        else:
            row.value, row.is_protected = "false", True
        await s.commit()
    db_run(seed)

    r = put(kiosk(PARK), category_code="housing", field_code="is_owner", value="true", value_status="KNOWN")
    assert r.status_code == 403 and r.json()["error_code"] == "PROTECTED_FIELD_DENIED"

    async def stored(s):
        return await s.get(MemberCategoryValue, (uuid.UUID(mid), "housing", "is_owner"))
    row = db_run(stored)
    assert row.value == "false"   # 바뀌지 않았어야 함

    async def cleanup(s):
        row = await s.get(MemberCategoryValue, (uuid.UUID(mid), "housing", "is_owner"))
        if row is not None:
            await s.delete(row)
            await s.commit()
    db_run(cleanup)
