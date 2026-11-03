"""BE-054 — scripts/import_yeongam_notices.py: 실제 공지 수집 결과를 notice·notice_version으로
들여오는 가져오기 스크립트. 원문 보존, 항목별로 쪼개서 저장, external_id로 재실행해도
중복 안 만들고 내용이 바뀐 경우에만 새 버전이 추가되는지 확인한다.
[백엔드 수정] 261103 — Data 요청: collected_at을 as_of로 저장, 내용 동일하면 버전 유지."""
import asyncio
import json
import os
import tempfile
from datetime import datetime, timezone

from sqlalchemy import select

from app.models.mvp import Notice, NoticeTargetVillage, NoticeVersion
from scripts.import_yeongam_notices import main as import_main
from tests.conftest import db_run

SAMPLE = {
    "collected_at": "2026-11-02T00:00:00+00:00",
    "production_ready": False,
    "items": [
        {
            "notice_id": "test_notice_be054_01",
            "title": "시험 공지 — 건강 상담",
            "department": "시험팀",
            "published_at": "2026-11-01",
            "source_url": "https://example.test/notice/1",
            "content": "원문 전체 내용입니다.\n여러 줄이어도 그대로 보존됩니다.",
            "application_period_text": ["○ 신청기간: 2026. 11. 1.(일) ~ 11. 10.(화)"],
            "application_method_text": ["○ 신청방법: 전화 또는 방문"],
            "target_text": ["○ 대상: 65세 이상 주민"],
            "event_schedule_text": ["○ 일정: 매주 화요일 10:00~12:00"],
            "contact_text": ["문의: 061-000-0000"],
            "operating_hours_text": ["○ 운영일: 매주 화·목"],
            "place_text": ["○ 장소: 시험 보건소"],
            "cost_text": ["○ 비용: 무료"],
            "preparation_text": ["○ 준비물: 신분증"],
            "phone_numbers": ["061-000-0000"],
        },
    ],
}


def _write_sample(items=None):
    data = {**SAMPLE, "items": items if items is not None else SAMPLE["items"]}
    fd, path = tempfile.mkstemp(suffix=".json")
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False)
    return path


def import_main_sync(path):
    asyncio.run(import_main(path))


def import_main_sync_twice(path):
    # [백엔드 추가] 261102 — asyncio.run()을 두 번 따로 부르면 전역 SessionLocal(풀 있는 엔진)이
    # 첫 번째 루프에 묶인 연결을 두 번째(새) 루프에서 재사용하려다 "Event loop is closed"로 깨진다.
    # 한 이벤트 루프 안에서 순서대로 두 번 실행해 재현한다(실제 CLI 실행은 매번 새 프로세스라 문제 없음).
    async def run_both():
        await import_main(path)
        await import_main(path)
    asyncio.run(run_both())


def _run_cleanup(external_id):
    async def f(s):
        notice = (await s.execute(select(Notice).where(Notice.external_id == external_id))).scalar_one_or_none()
        if notice is None:
            return
        await s.execute(NoticeTargetVillage.__table__.delete().where(
            NoticeTargetVillage.notice_id == notice.notice_id))
        await s.execute(NoticeVersion.__table__.delete().where(NoticeVersion.notice_id == notice.notice_id))
        await s.delete(notice)
        await s.commit()
    db_run(f)


def test_import_creates_notice_with_split_fields_and_preserved_original():
    path = _write_sample()
    try:
        import_main_sync(path)

        async def check(s):
            notice = (await s.execute(select(Notice).where(
                Notice.external_id == "test_notice_be054_01"))).scalar_one()
            version = (await s.execute(select(NoticeVersion).where(
                NoticeVersion.notice_id == notice.notice_id))).scalar_one()
            return notice, version
        notice, version = db_run(check)

        assert notice.provider_org == "시험팀"
        assert version.version_no == 1
        assert version.original_text == "원문 전체 내용입니다.\n여러 줄이어도 그대로 보존됩니다."
        assert version.target_conditions == "○ 대상: 65세 이상 주민"
        assert version.how_to_apply == "○ 신청방법: 전화 또는 방문"
        assert version.event_date == "○ 일정: 매주 화요일 10:00~12:00"
        assert version.application_deadline == "○ 신청기간: 2026. 11. 1.(일) ~ 11. 10.(화)"
        assert version.source == "https://example.test/notice/1"
        # [백엔드 추가] 261103 — as_of는 Back이 저장을 실행한 시각이 아니라 Data의 collected_at
        assert version.as_of == datetime(2026, 11, 2, 0, 0, tzinfo=timezone.utc)
    finally:
        os.remove(path)
        _run_cleanup("test_notice_be054_01")


def test_reimport_identical_content_does_not_add_version():
    """[백엔드 수정] 261103 — Data 요청: 내용이 안 바뀌었으면 재적재해도 버전이 안 쌓여야 한다."""
    path = _write_sample()
    try:
        import_main_sync_twice(path)

        async def check(s):
            rows = (await s.execute(select(Notice).where(
                Notice.external_id == "test_notice_be054_01"))).scalars().all()
            versions = (await s.execute(select(NoticeVersion).where(
                NoticeVersion.notice_id == rows[0].notice_id))).scalars().all() if rows else []
            return rows, versions
        notices, versions = db_run(check)

        assert len(notices) == 1          # 중복 생성 안 됨
        assert len(versions) == 1         # 내용이 같으므로 버전도 그대로
    finally:
        os.remove(path)
        _run_cleanup("test_notice_be054_01")


def test_reimport_changed_content_adds_new_version():
    """내용이 실제로 바뀌면(제목 변경) 새 버전이 추가돼야 한다."""
    path1 = _write_sample()
    try:
        import_main_sync(path1)
        changed = [{**SAMPLE["items"][0], "title": "시험 공지 — 건강 상담(수정됨)"}]
        path2 = _write_sample(changed)
        try:
            import_main_sync(path2)
        finally:
            os.remove(path2)

        async def check(s):
            rows = (await s.execute(select(Notice).where(
                Notice.external_id == "test_notice_be054_01"))).scalars().all()
            versions = (await s.execute(select(NoticeVersion).where(
                NoticeVersion.notice_id == rows[0].notice_id))).scalars().all() if rows else []
            return rows, versions
        notices, versions = db_run(check)

        assert len(notices) == 1
        assert sorted(v.version_no for v in versions) == [1, 2]
        latest = max(versions, key=lambda v: v.version_no)
        assert latest.title == "시험 공지 — 건강 상담(수정됨)"
    finally:
        os.remove(path1)
        _run_cleanup("test_notice_be054_01")


def test_long_text_fields_do_not_truncate():
    long_line = "○ 운영일정: " + ("매주 화요일 10시부터 12시까지 상담을 진행합니다. " * 10)
    items = [{**SAMPLE["items"][0], "notice_id": "test_notice_be054_long",
             "event_schedule_text": [long_line]}]
    path = _write_sample(items)
    try:
        import_main_sync(path)

        async def check(s):
            notice = (await s.execute(select(Notice).where(
                Notice.external_id == "test_notice_be054_long"))).scalar_one()
            version = (await s.execute(select(NoticeVersion).where(
                NoticeVersion.notice_id == notice.notice_id))).scalar_one()
            return version
        version = db_run(check)
        assert version.event_date == long_line.strip()   # 안 잘림 (Text 컬럼) — _joined()이 줄 끝 공백만 정리
    finally:
        os.remove(path)
        _run_cleanup("test_notice_be054_long")
