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

# [백엔드 추가] 261112 — Front 재요청(v4 🟡4~6): 시작·끝 시간 검사와 time_slot 재계산.
# 등록(pumasi_apply.py)·수정(pumasi_manage.py)·초안(drafts.py)이 모두 같은 규칙을 쓰게 여기 모아 둔다.


def pumasi_time_validation_error(start: time, end: time) -> str | None:
    """시작·끝 시간이 규칙에 맞는지. 통과하면 None, 아니면 실패 이유.
    분은 10분 단위 · 시작 ≠ 끝 · 끝이 시작보다 이르면(자정 넘김) 시작이 저녁 6시 이후여야 한다."""
    if start.minute % 10 != 0 or end.minute % 10 != 0:
        return "must_be_10_minute_increments"
    if start == end:
        return "start_equals_end"
    if end < start and start < time(18, 0):
        return "midnight_cross_requires_evening_start"
    return None


def pumasi_time_slot_code(start: time, end: time) -> str:
    """시작·끝 시간으로 time_slot을 다시 정한다 (pumasi_time_validation_error를 먼저 통과한 값이어야 한다).
    ① 시작 ≥ 18:00 또는 자정 넘김 → EVENING  ② 끝 ≤ 12:00 → MORNING
    ③ 시작 ≥ 12:00 → AFTERNOON  ④ 그 밖 → ALL_DAY"""
    if start >= time(18, 0) or end < start:
        return "EVENING"
    if end <= time(12, 0):
        return "MORNING"
    if start >= time(12, 0):
        return "AFTERNOON"
    return "ALL_DAY"


def pumasi_times_overlap(a_start: time | None, a_end: time | None, a_slot: str,
                        b_start: time | None, b_end: time | None, b_slot: str) -> bool:
    """두 모집(같은 날)의 시간이 겹치는가. 둘 다 시작·끝 시간이 있으면 실제 시간으로(자정 넘김은
    끝에 24시간 더해서) 비교하고, 하나라도 없으면 time_slot으로 비교한다(종일은 저녁과는 안 겹침)."""
    if a_start and a_end and b_start and b_end:
        def minutes(s: time, e: time) -> tuple[int, int]:
            s_m, e_m = s.hour * 60 + s.minute, e.hour * 60 + e.minute
            return s_m, (e_m + 24 * 60 if e_m <= s_m else e_m)
        a_s, a_e = minutes(a_start, a_end)
        b_s, b_e = minutes(b_start, b_end)
        return a_s < b_e and b_s < a_e
    if {a_slot, b_slot} == {"ALL_DAY", "EVENING"}:
        return False
    return a_slot == b_slot or "ALL_DAY" in (a_slot, b_slot)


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
