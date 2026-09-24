"""복지 정보 시드 — DB 의 복지(WELFARE) 종류 공지에서 복지 정보를 만든다.

복지 자료 수집(데이터 담당)이 끝나기 전까지 화면과 API 를 확인하기 위한 개발용 스크립트입니다.
새로 지어내지 않고 이미 넣은 공지(scripts/seed_notices.py)의 제목·원문·신청 방법을 그대로 옮기며,
가상 자료라서 is_virtual=true 로 표시합니다. 여러 번 실행해도 같은 결과입니다.

실행: docker compose run --rm api python -m scripts.seed_welfare   (seed_notices 다음에)
"""
import asyncio

from sqlalchemy import delete, select

from app.core.db import SessionLocal
from app.models.mvp import Notice, NoticeVersion, WelfareProgram


async def main() -> None:
    async with SessionLocal() as s:
        rows = (await s.execute(
            select(Notice, NoticeVersion)
            .join(NoticeVersion, NoticeVersion.notice_id == Notice.notice_id)
            .where(NoticeVersion.category_code == "WELFARE")
            .order_by(NoticeVersion.publish_start.desc()))).all()
        await s.execute(delete(WelfareProgram))
        for notice, v in rows:
            body = (v.easy_description or v.original_text or "").strip()
            s.add(WelfareProgram(
                program_id=f"wp_{str(notice.notice_id)[:8]}",
                title=v.title,
                target_summary=(v.target_conditions or body[:200] or None),
                how_to_apply=v.how_to_apply, contact_org=notice.provider_org,
                contact_phone=None, contact_place=None,
                as_of=v.as_of, is_virtual=True))
        await s.commit()
        print(f"복지 정보 {len(rows)}건을 넣었습니다. (공지에서 가져온 가상 자료)")


if __name__ == "__main__":
    asyncio.run(main())
