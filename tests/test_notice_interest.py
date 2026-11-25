"""공지 관심 등록(저장) — 복지 관심 등록(welfare_interest)과 같은 "나중에 보기" 북마크.
[백엔드 추가] 261125 — 사용자 요청: 공지에도 같은 저장 기능 필요."""
import uuid
from datetime import datetime, timedelta, timezone

from sqlalchemy import delete, select

from app.models import Village
from app.models.mvp import Notice, NoticeInterest, NoticeTargetVillage, NoticeVersion
from tests.conftest import PARK, db_run


def _make_notice():
    nid = uuid.uuid4()
    title = f"관심등록테스트 {uuid.uuid4().hex[:8]}"

    async def add(s):
        home = (await s.execute(select(Village.village_id).order_by(Village.village_name))).scalars().first()
        s.add(Notice(notice_id=nid, provider_org="테스트", status="PUBLISHED"))
        await s.flush()
        s.add(NoticeVersion(notice_version_id=uuid.uuid4(), notice_id=nid, version_no=1,
                            category_code="NOTICE", title=title,
                            publish_start=datetime.now(timezone.utc) - timedelta(hours=1)))
        s.add(NoticeTargetVillage(notice_id=nid, village_id=home))
        await s.commit()
    db_run(add)
    return nid, title


def _clean_notice(nid):
    async def clean(s):
        await s.execute(delete(NoticeInterest).where(NoticeInterest.notice_id == nid))
        await s.execute(delete(NoticeTargetVillage).where(NoticeTargetVillage.notice_id == nid))
        await s.execute(delete(NoticeVersion).where(NoticeVersion.notice_id == nid))
        await s.execute(delete(Notice).where(Notice.notice_id == nid))
        await s.commit()
    db_run(clean)


def test_add_interest_is_idempotent_and_shows_in_my_applications(kiosk):
    k = kiosk(PARK)
    nid, title = _make_notice()
    try:
        r1 = k.post(f"/notices/{nid}/interest")
        assert r1.status_code == 200, r1.text
        assert r1.json() == {"notice_id": str(nid), "interested": True}
        r2 = k.post(f"/notices/{nid}/interest")  # 두 번 눌러도 안전
        assert r2.status_code == 200 and r2.json()["interested"] is True

        apps = k.get("/me/applications").json()
        notice_items = [i for i in apps["notice"] if i["item_id"] == str(nid)]
        assert len(notice_items) == 1
        assert notice_items[0]["title"] == title
        assert notice_items[0]["status"]["code"] == "INTERESTED"
        # [백엔드 추가] 261125 — FE 요청: [보기] 때 한 번 더 묻지 않고 바로 열 수 있게 최신 버전 번호
        assert notice_items[0]["version_no"] == 1
    finally:
        _clean_notice(nid)


def test_remove_interest_drops_it_from_my_applications(kiosk):
    k = kiosk(PARK)
    nid, _ = _make_notice()
    try:
        k.post(f"/notices/{nid}/interest")
        r = k.delete(f"/notices/{nid}/interest")
        assert r.status_code == 200
        assert r.json() == {"notice_id": str(nid), "interested": False}

        apps = k.get("/me/applications").json()
        assert all(i["item_id"] != str(nid) for i in apps["notice"])
    finally:
        _clean_notice(nid)


def test_add_interest_for_missing_notice_is_404(kiosk):
    k = kiosk(PARK)
    r = k.post(f"/notices/{uuid.uuid4()}/interest")
    assert r.status_code == 404


def test_add_interest_requires_member(kiosk):
    k = kiosk(None)  # 비회원
    nid, _ = _make_notice()
    try:
        r = k.post(f"/notices/{nid}/interest")
        assert r.status_code == 403
    finally:
        _clean_notice(nid)


def test_saved_notice_version_no_follows_latest_version(kiosk):
    """[백엔드 추가] 261125 — FE 요청: 저장한 뒤 공지가 새 버전으로 바뀌어도 version_no는
    저장 당시가 아니라 항상 최신 버전을 가리켜야 한다(그래야 [보기]가 최신 내용을 연다)."""
    k = kiosk(PARK)
    nid, title = _make_notice()
    try:
        k.post(f"/notices/{nid}/interest")

        async def add_v2(s):
            s.add(NoticeVersion(notice_version_id=uuid.uuid4(), notice_id=nid, version_no=2,
                                category_code="NOTICE", title=f"{title} (수정됨)",
                                publish_start=datetime.now(timezone.utc)))
            await s.commit()
        db_run(add_v2)

        apps = k.get("/me/applications").json()
        item = next(i for i in apps["notice"] if i["item_id"] == str(nid))
        assert item["version_no"] == 2 and item["title"] == f"{title} (수정됨)"
    finally:
        _clean_notice(nid)
