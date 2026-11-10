"""오래된 공지·복지 혜택을 지우지 않고 ARCHIVED로만 분리하는지 확인한다(팀 결정 261110).
자료는 그대로 DB에 남고, 상태만 바뀌어서 목록·상세에서 빠지는지가 핵심."""
import asyncio
import uuid
from datetime import date, datetime, timedelta, timezone

from sqlalchemy import select

from app.models.mvp import Notice, NoticeVersion, WelfareProgram
from scripts.archive_old_content import main as archive_main
from tests.conftest import db_run


def archive_main_sync(days, dry_run):
    # [백엔드 추가] 261110 — app.core.db의 전역 엔진(풀 있음)으로 연 커넥션이 이번 asyncio.run()의
    # 이벤트 루프에 묶인 채 풀에 남으면, 다음 테스트의 새 루프에서 그 커넥션을 정리하려다
    # "다른 루프에 묶여 있다" 오류가 난다. 매번 끝에 풀을 비워서 다음 테스트로 안 넘어가게 한다.
    async def go():
        await archive_main(days, dry_run)
        from app.core.db import engine
        await engine.dispose()
    asyncio.run(go())

VILLAGE_ID = "00000000-0000-0000-0000-00000000a001"


def _cleanup(notice_ids=(), program_ids=()):
    async def f(s):
        for nid in notice_ids:
            for v in (await s.execute(
                select(NoticeVersion).where(NoticeVersion.notice_id == nid))).scalars().all():
                await s.delete(v)
            n = await s.get(Notice, nid)
            if n is not None:
                await s.delete(n)
        for pid in program_ids:
            p = await s.get(WelfareProgram, pid)
            if p is not None:
                await s.delete(p)
        await s.commit()
    db_run(f)


def test_old_notice_gets_archived_recent_one_stays():
    old_id = uuid.uuid4()
    recent_id = uuid.uuid4()
    now = datetime.now(timezone.utc)

    async def make(s):
        s.add(Notice(notice_id=old_id, provider_org="시험", status="PUBLISHED"))
        s.add(NoticeVersion(notice_id=old_id, version_no=1, category_code="NOTICE",
                            title="옛 공지", publish_start=now - timedelta(days=800)))
        s.add(Notice(notice_id=recent_id, provider_org="시험", status="PUBLISHED"))
        s.add(NoticeVersion(notice_id=recent_id, version_no=1, category_code="NOTICE",
                            title="최근 공지", publish_start=now - timedelta(days=10)))
        await s.commit()
    db_run(make)

    try:
        archive_main_sync(730, False)

        async def check(s):
            old = await s.get(Notice, old_id)
            recent = await s.get(Notice, recent_id)
            return old.status, recent.status
        old_status, recent_status = db_run(check)
        assert old_status == "ARCHIVED"
        assert recent_status == "PUBLISHED"
    finally:
        _cleanup(notice_ids=[old_id, recent_id])


def test_old_welfare_program_gets_archived():
    old_id = f"be_archive_test_{uuid.uuid4().hex[:8]}"
    recent_id = f"be_archive_test_{uuid.uuid4().hex[:8]}"
    today = date.today()
    now = datetime.now(timezone.utc)

    async def make(s):
        s.add(WelfareProgram(program_id=old_id, title="옛 혜택", application_end=today - timedelta(days=800),
                             as_of=now, status="ACTIVE", source="test", external_id=old_id))
        s.add(WelfareProgram(program_id=recent_id, title="최근 혜택", application_end=today + timedelta(days=10),
                             as_of=now, status="ACTIVE", source="test", external_id=recent_id))
        await s.commit()
    db_run(make)

    try:
        archive_main_sync(730, False)

        async def check(s):
            old = await s.get(WelfareProgram, old_id)
            recent = await s.get(WelfareProgram, recent_id)
            return old.status, recent.status
        old_status, recent_status = db_run(check)
        assert old_status == "ARCHIVED"
        assert recent_status == "ACTIVE"
    finally:
        _cleanup(program_ids=[old_id, recent_id])


def test_dry_run_does_not_change_anything():
    old_id = uuid.uuid4()
    now = datetime.now(timezone.utc)

    async def make(s):
        s.add(Notice(notice_id=old_id, provider_org="시험", status="PUBLISHED"))
        s.add(NoticeVersion(notice_id=old_id, version_no=1, category_code="NOTICE",
                            title="옛 공지", publish_start=now - timedelta(days=800)))
        await s.commit()
    db_run(make)

    try:
        archive_main_sync(730, True)

        async def check(s):
            n = await s.get(Notice, old_id)
            return n.status
        assert db_run(check) == "PUBLISHED"
    finally:
        _cleanup(notice_ids=[old_id])
