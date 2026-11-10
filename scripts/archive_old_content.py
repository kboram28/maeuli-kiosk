"""오래된 공지·복지 혜택을 지우지 않고 ARCHIVED 상태로 분리한다 (팀 결정 261110).

삭제가 아니라 상태만 바꾼다 — 기존 목록·상세 조회는 이미 PUBLISHED/ACTIVE만 보여주므로
(app/api/notice.py, app/api/welfare.py), ARCHIVED로 바뀌면 화면·상세에서 자동으로 빠진다.
자료 자체는 DB에 그대로 남는다.

대상: 게시된 지 ARCHIVE_DAYS(기본 730일=2년)가 지난 공지, 신청 기간이 끝난 지(또는
수집된 지) ARCHIVE_DAYS가 지난 복지 혜택.

실행: docker compose exec -T api python -m scripts.archive_old_content
      docker compose exec -T api python -m scripts.archive_old_content --days 1095  (기간 바꿔서)
      docker compose exec -T api python -m scripts.archive_old_content --dry-run    (바꾸지 않고 개수만 확인)
"""
import argparse
import asyncio
from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select, update

from app.core.db import SessionLocal
from app.models.mvp import Notice, NoticeVersion, WelfareProgram

ARCHIVE_DAYS = 730  # 팀 결정 261110 — 2년


async def _archive_notices(db, cutoff: datetime, dry_run: bool) -> int:
    """마지막 버전의 publish_start가 cutoff보다 오래된 PUBLISHED 공지를 ARCHIVED로 바꾼다."""
    latest_version = (
        select(NoticeVersion.notice_id, func.max(NoticeVersion.publish_start).label("latest_start"))
        .group_by(NoticeVersion.notice_id)
    ).subquery()

    target_ids = (await db.execute(
        select(Notice.notice_id)
        .join(latest_version, latest_version.c.notice_id == Notice.notice_id)
        .where(Notice.status == "PUBLISHED", latest_version.c.latest_start < cutoff)
    )).scalars().all()

    if dry_run or not target_ids:
        return len(target_ids)

    await db.execute(update(Notice).where(Notice.notice_id.in_(target_ids)).values(status="ARCHIVED"))
    return len(target_ids)


async def _archive_welfare(db, cutoff: datetime, dry_run: bool) -> int:
    """application_end(없으면 as_of)가 cutoff보다 오래된 ACTIVE 복지 혜택을 ARCHIVED로 바꾼다."""
    cutoff_date = cutoff.date()
    target_ids = (await db.execute(
        select(WelfareProgram.program_id).where(
            WelfareProgram.status != "ARCHIVED",
            ((WelfareProgram.application_end.is_not(None)) & (WelfareProgram.application_end < cutoff_date))
            | ((WelfareProgram.application_end.is_(None)) & (WelfareProgram.as_of < cutoff))
        )
    )).scalars().all()

    if dry_run or not target_ids:
        return len(target_ids)

    await db.execute(update(WelfareProgram).where(WelfareProgram.program_id.in_(target_ids)).values(status="ARCHIVED"))
    return len(target_ids)


async def main(days: int, dry_run: bool) -> None:
    cutoff = datetime.now(timezone.utc) - timedelta(days=days)
    async with SessionLocal() as db:
        notice_count = await _archive_notices(db, cutoff, dry_run)
        welfare_count = await _archive_welfare(db, cutoff, dry_run)
        if not dry_run:
            await db.commit()
        prefix = "[dry-run] " if dry_run else ""
        print(f"{prefix}notice: {notice_count}건 ARCHIVED ({cutoff.date()} 이전 게시)")
        print(f"{prefix}welfare_program: {welfare_count}건 ARCHIVED ({cutoff.date()} 이전 신청 마감·수집)")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--days", type=int, default=ARCHIVE_DAYS, help="보관 기준 일수 (기본 730일=2년)")
    parser.add_argument("--dry-run", action="store_true", help="바꾸지 않고 대상 개수만 출력")
    args = parser.parse_args()
    asyncio.run(main(args.days, args.dry_run))
