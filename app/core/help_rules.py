"""품앗이 규칙 도구 — 마감 비교, 정정 기한, 지원 마감 시각.

값으로 바뀌는 규칙(마감 시각의 시, 정정 일수)은 설정값(app_config)에서 읽는다 (명세서 1.5).
시각은 모두 시간대가 붙은(timezone-aware) 값으로 비교한다.
"""
import uuid
from datetime import date, datetime, time, timedelta

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.app_config import get_config_int
from app.core.crypto import decrypt_text  # [백엔드 추가] 261019
from app.core.time import KST, now_kst
from app.models.mvp import HelpRequestEvent, Member

RESULT_REPORTED = "COMPLETED"   # HELP_REQUEST_EVENT.change_type: 결과 보고 (정정은 CORRECTED)


def deadline_passed(deadline: datetime, now: datetime | None = None) -> bool:
    """지원·취소 마감이 지났는가. 마감 시각 정각부터 지난 것으로 본다(>=)."""
    return (now or now_kst()) >= deadline


def help_deadline(work_date: date, hour: int = 18) -> datetime:
    """지원 마감: 작업일 하루 전 hour 시 (KST). hour 는 설정값 help.apply_deadline_hour."""
    return datetime.combine(work_date - timedelta(days=1), time(hour, 0), tzinfo=KST)


async def help_deadline_for(db: AsyncSession, work_date: date) -> datetime:
    return help_deadline(work_date, await get_config_int(db, "help.apply_deadline_hour"))


async def deadline_hour_label(db: AsyncSession) -> str:
    """안내 문장용: 18 → '저녁 6시'"""
    hour = await get_config_int(db, "help.apply_deadline_hour")
    return f"저녁 {hour - 12}시" if hour > 12 else (f"낮 {hour}시" if hour == 12 else f"아침 {hour}시")


async def correctable_until_map(db: AsyncSession, request_ids: list[str]) -> dict[str, datetime | None]:
    """모집별 결과 정정 기한. 가장 이른 결과 보고 시각 + 정정 일수. 보고 전이면 None.
    정정(CORRECTED)을 해도 기한은 늘어나지 않는다. 여러 모집을 한 번에 가져온다(N+1 방지)."""
    if not request_ids:
        return {}
    days = await get_config_int(db, "help.result_correction_days")
    rows = (await db.execute(
        select(HelpRequestEvent.help_request_id, func.min(HelpRequestEvent.occurred_at))
        .where(HelpRequestEvent.help_request_id.in_(request_ids),
               HelpRequestEvent.change_type == RESULT_REPORTED)
        .group_by(HelpRequestEvent.help_request_id))).all()
    reported = {rid: at for rid, at in rows}
    return {rid: (reported[rid] + timedelta(days=days) if rid in reported else None)
            for rid in request_ids}


async def correctable_until(db: AsyncSession, request_id: str) -> datetime | None:
    return (await correctable_until_map(db, [request_id]))[request_id]


async def display_names(db: AsyncSession, member_ids: list[str]) -> dict[str, str]:
    """회원 ID -> 표시 이름. 회원 ID 가 UUID 가 아니면(모델 Mock 등) 건너뛴다."""
    ids = []
    for m in set(member_ids):
        try:
            ids.append(uuid.UUID(m))
        except (ValueError, TypeError):
            pass
    if not ids:
        return {}
    rows = (await db.execute(select(Member.member_id, Member.name).where(Member.member_id.in_(ids)))).all()
    return {str(i): decrypt_text(n) for i, n in rows}
