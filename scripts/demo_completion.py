"""결과 보고 시연 데이터 (10/1 시연).

김영수(1948-03-12)가 올린 모집 1건, 작업일 9/30 오전, 인원 2명, 상태 CLOSED,
지원자 박순자(1951-07-04)·이만석(1945-11-28) 둘 다 APPLIED(내부 CONFIRMED).
seed_pumasi 가 이 데이터를 함께 넣고, scripts/reset_demo_completion.py 가 결과 보고 전 상태로 되돌린다.
"""
from datetime import date, datetime, time, timedelta, timezone

from sqlalchemy import delete, select

from app.core.crypto import decrypt_text  # [백엔드 추가] 261019
from app.core.time import KST
from app.models.mvp import HelpApplication, HelpRequest, HelpRequestEvent, Member, Village

# 번호는 일부러 숫자가 아니게 둔다 (새 모집 번호 HR001, HR002… 를 매길 때 세지 않도록)
DEMO_REQUEST_ID = "HR-DEMO01"
DEMO_APPLICATION_IDS = ("HA-DEMO01", "HA-DEMO02")
DEMO_WORK_DATE = date(2026, 9, 30)          # 시연일(10/1) 기준 이미 지난 날
REQUESTER = ("김영수", date(1948, 3, 12))
APPLICANTS = (("박순자", date(1951, 7, 4)), ("이만석", date(1945, 11, 28)))


async def _member_id(s, name: str, birth: date) -> str | None:
    # [백엔드 수정] 261019 — name이 암호화 저장이라 DB가 직접 비교 못 한다.
    candidates = (await s.execute(select(Member).where(Member.birth_date == birth))).scalars().all()
    match = next((m for m in candidates if decrypt_text(m.name) == name), None)
    return str(match.member_id) if match else None


async def reset_demo_completion(s) -> str:
    """시연 모집을 결과 보고 전 상태로 되돌린다. 여러 번 돌려도 같은 결과다. 결과 메시지를 돌려준다."""
    requester = await _member_id(s, *REQUESTER)
    applicants = [await _member_id(s, *a) for a in APPLICANTS]
    if requester is None or any(a is None for a in applicants):
        return "시연 주민(김영수·박순자·이만석)이 없어 결과 보고 시연 데이터를 넣지 못했습니다. seed 를 먼저 실행하세요."

    village = (await s.execute(select(Village.village_id).limit(1))).scalar_one_or_none()
    # 이 모집의 결과 보고·정정 이력과 지원을 지우고 처음 모양으로 다시 만든다
    await s.execute(delete(HelpRequestEvent).where(HelpRequestEvent.help_request_id == DEMO_REQUEST_ID))
    await s.execute(delete(HelpApplication).where(HelpApplication.help_request_id == DEMO_REQUEST_ID))
    await s.execute(delete(HelpRequest).where(HelpRequest.help_request_id == DEMO_REQUEST_ID))
    await s.flush()

    now = datetime.now(timezone.utc)
    deadline = datetime.combine(DEMO_WORK_DATE - timedelta(days=1), time(18, 0), tzinfo=KST)
    applied_at = datetime.combine(DEMO_WORK_DATE - timedelta(days=2), time(10, 0), tzinfo=KST)
    s.add(HelpRequest(
        help_request_id=DEMO_REQUEST_ID, request_version=1, work_date=DEMO_WORK_DATE,
        time_slot_code="MORNING", time_slot_label="오전",
        place="마을회관 앞 화단", place_detail="마을회관 앞 화단 (가상 세부 위치)",
        task="화단 풀 뽑기 (결과 보고 시연용)", task_type="ETC", equipment=None,
        headcount=2, applied_count=2, request_status_code="CLOSED", request_status_label="마감",
        apply_deadline_at=deadline.astimezone(timezone.utc), requester_member_id=requester,
        village_id=str(village) if village else None, updated_at=now))
    await s.flush()
    for application_id, member_id in zip(DEMO_APPLICATION_IDS, applicants):
        s.add(HelpApplication(
            application_id=application_id, help_request_id=DEMO_REQUEST_ID,
            applicant_member_id=member_id, applied_request_version=1,
            application_status="CONFIRMED",       # 명세의 APPLIED (내부 이름 CONFIRMED)
            applied_at=applied_at.astimezone(timezone.utc), updated_at=now))
    await s.commit()
    return f"결과 보고 시연 모집({DEMO_REQUEST_ID}, 작업일 {DEMO_WORK_DATE}, 지원 2건)을 보고 전 상태로 되돌렸습니다."
