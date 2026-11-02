"""실행·오류 로그(audit_log). 호출한 쪽의 트랜잭션에 같이 들어가고, 커밋은 호출한 쪽이 합니다."""
import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.models import AuditLog


def write_audit(
    db: AsyncSession,
    *,
    stage: str,
    actor_type: str,
    result: str,
    session_id: uuid.UUID | None = None,
    member_id: uuid.UUID | None = None,
    account_id: uuid.UUID | None = None,
    target_type: str | None = None,
    target_id: str | None = None,
    error_code: str | None = None,
    detail: str | None = None,
) -> None:
    db.add(AuditLog(
        audit_log_id=uuid.uuid4(), stage=stage, actor_type=actor_type, result=result,
        session_id=session_id, member_id=member_id, account_id=account_id,
        target_type=target_type, target_id=target_id, error_code=error_code, detail=detail,
    ))