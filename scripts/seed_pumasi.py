"""품앗이 시드 — 모델 담당의 Mock 품앗이 모집(app/ai/mocks/mock_data.py)을 DB 에 넣습니다.

시연·테스트할 때 신청 기한이 지나 있지 않도록 날짜를 '오늘 기준'으로 옮겨서 넣습니다.
(가장 이른 작업 날짜가 내일이 되도록 모든 날짜를 같은 만큼 이동)
지원 내역(help_application)은 모두 지우고 다시 시작합니다. 여러 번 실행해도 같은 결과입니다.

실행: docker compose run --rm api python -m scripts.seed_pumasi
"""
import asyncio
from datetime import date, datetime, timedelta, timezone

from sqlalchemy import delete

from app.ai.mocks.mock_data import MOCK_PUMASI_HELP_REQUEST_LIST
from app.core.db import SessionLocal
from app.core.time import KST
from app.models.mvp import HelpApplication, HelpRequest, HelpRequestEvent, Village
from scripts.demo_completion import reset_demo_completion


async def main() -> None:
    today = datetime.now(KST).date()
    first = min(date.fromisoformat(r["work_date"]) for r in MOCK_PUMASI_HELP_REQUEST_LIST)
    shift = timedelta(days=(today + timedelta(days=1) - first).days)

    async with SessionLocal() as s:
        # 모집은 첫 번째 마을에 올라온 것으로 둔다 (이장님이 담당 마을의 현황을 볼 수 있게)
        village = (await s.execute(Village.__table__.select())).first()
        village_id = str(village.village_id) if village else None

        await s.execute(delete(HelpRequestEvent))
        await s.execute(delete(HelpApplication))
        await s.execute(delete(HelpRequest))
        for r in MOCK_PUMASI_HELP_REQUEST_LIST:
            full = r["applied_count"] >= r["headcount"]
            # 데모용 가상 세부 위치 (공개 장소 place 는 그대로). 요청자·지원한 본인에게만 보이는지 확인하는 데 쓴다.
            detail = f"{r['place']} 입구 쪽 (가상 세부 위치)"
            deadline = datetime.fromisoformat(r["apply_deadline_at"]) + shift
            s.add(HelpRequest(
                help_request_id=r["help_request_id"],
                request_version=r["request_version"],
                work_date=date.fromisoformat(r["work_date"]) + shift,
                time_slot_code=r["time_slot"]["code"],
                time_slot_label=r["time_slot"]["label"],
                place=r["place"], place_detail=detail, task=r["task"],
                task_type=r.get("task_type", "ETC"),
                equipment=r.get("equipment"),
                headcount=r["headcount"], applied_count=r["applied_count"],
                request_status_code="FULL" if full else "RECRUITING",
                request_status_label="모집 완료" if full else "모집 중",
                apply_deadline_at=deadline.astimezone(timezone.utc),
                village_id=village_id, updated_at=datetime.now(timezone.utc),
            ))
        await s.commit()
        print(f"품앗이 모집 {len(MOCK_PUMASI_HELP_REQUEST_LIST)}건을 넣었습니다. (날짜 {shift.days}일 이동, 오늘={today})")
        # 결과 보고 시연용 모집 1건 (작업일 9/30 고정 — 날짜를 옮기지 않는다)
        print(await reset_demo_completion(s))


if __name__ == "__main__":
    asyncio.run(main())
