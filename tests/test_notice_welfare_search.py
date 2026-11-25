"""하이브리드 검색 1단계 — q(검색어) 필터를 SQL(pg_trgm ILIKE)로 옮긴 뒤의 동작 확인.
[백엔드 추가] 261125 — AI 요청(261125 하이브리드 검색 1단계). 지금까지 q 필터 자체를
직접 검증하는 테스트가 없었어서 새로 만든다: 공백 무시, 여러 검색어 OR, 공지는 최신
버전만 본다는 세 가지를 확인한다."""
import uuid
from datetime import datetime, timedelta, timezone

from sqlalchemy import delete, select

from app.models import Village
from app.models.mvp import Notice, NoticeTargetVillage, NoticeVersion, WelfareProgram
from tests.conftest import db_run


def _home_village_stmt():
    return select(Village.village_id).order_by(Village.village_name)


def test_notice_q_ignores_spaces_and_matches_any_term(kiosk):
    k = kiosk(None)
    nid = uuid.uuid4()

    async def add(s):
        home = (await s.execute(_home_village_stmt())).scalars().first()
        s.add(Notice(notice_id=nid, provider_org="테스트", status="PUBLISHED"))
        await s.flush()
        s.add(NoticeVersion(notice_version_id=uuid.uuid4(), notice_id=nid, version_no=1,
                            category_code="NOTICE", title="마을회관 보수 공사 안내",
                            publish_start=datetime.now(timezone.utc) - timedelta(hours=1)))
        s.add(NoticeTargetVillage(notice_id=nid, village_id=home))
        await s.commit()
    db_run(add)
    try:
        titles_for = lambda q: {i["title"] for i in k.get(
            "/notices", params={"limit": 20, "q": q}).json()["items"]}
        # 검색어에 공백이 있어도("마을 회관") 공지 제목의 "마을회관"과 맞아야 한다
        assert "마을회관 보수 공사 안내" in titles_for(["마을 회관"])
        # 여러 검색어 중 하나만 맞아도(OR) 포함되어야 한다
        assert "마을회관 보수 공사 안내" in titles_for(["이상한검색어", "보수 공사"])
        # 아예 안 맞는 검색어면 빠져야 한다
        assert "마을회관 보수 공사 안내" not in titles_for(["전혀다른말"])
    finally:
        async def clean(s):
            await s.execute(delete(NoticeTargetVillage).where(NoticeTargetVillage.notice_id == nid))
            await s.execute(delete(NoticeVersion).where(NoticeVersion.notice_id == nid))
            await s.execute(delete(Notice).where(Notice.notice_id == nid))
            await s.commit()
        db_run(clean)


def test_notice_q_only_matches_latest_version(kiosk):
    """옛 버전 제목이 q와 맞아도, 최신 버전 제목이 안 맞으면 걸리지 않아야 한다
    (최신 버전을 먼저 고른 뒤에 q를 걸어야 한다는 요청서 1단계 조건)."""
    k = kiosk(None)
    nid = uuid.uuid4()

    async def add(s):
        home = (await s.execute(_home_village_stmt())).scalars().first()
        s.add(Notice(notice_id=nid, provider_org="테스트", status="PUBLISHED"))
        await s.flush()
        s.add(NoticeVersion(notice_version_id=uuid.uuid4(), notice_id=nid, version_no=1,
                            category_code="NOTICE", title="옛날제목 행사",
                            publish_start=datetime.now(timezone.utc) - timedelta(hours=2)))
        s.add(NoticeVersion(notice_version_id=uuid.uuid4(), notice_id=nid, version_no=2,
                            category_code="NOTICE", title="새제목 행사",
                            publish_start=datetime.now(timezone.utc) - timedelta(hours=1)))
        s.add(NoticeTargetVillage(notice_id=nid, village_id=home))
        await s.commit()
    db_run(add)
    try:
        titles_for = lambda q: {i["title"] for i in k.get(
            "/notices", params={"limit": 20, "q": q}).json()["items"]}
        assert "새제목 행사" in titles_for(["새제목"])
        assert "옛날제목 행사" not in titles_for(["옛날제목"])  # 옛 버전 제목으론 못 찾아야 함
        no_q = titles_for([])
        assert "새제목 행사" in no_q and "옛날제목 행사" not in no_q  # q 없을 때도 최신 버전 제목만 보임
    finally:
        async def clean(s):
            await s.execute(delete(NoticeTargetVillage).where(NoticeTargetVillage.notice_id == nid))
            await s.execute(delete(NoticeVersion).where(NoticeVersion.notice_id == nid))
            await s.execute(delete(Notice).where(Notice.notice_id == nid))
            await s.commit()
        db_run(clean)


def test_welfare_q_ignores_spaces_and_matches_title_or_summary(kiosk):
    k = kiosk(None)
    pid = "p_test_" + uuid.uuid4().hex[:8]

    async def add(s):
        s.add(WelfareProgram(program_id=pid, title="보청기 구입비 지원", status="ACTIVE",
                             target_summary="저소득 가정 노인", is_virtual=True,
                             as_of=datetime.now(timezone.utc)))
        await s.commit()
    db_run(add)
    try:
        titles_for = lambda q: {i["title"] for i in k.get(
            "/welfare-programs", params={"limit": 20, "q": q}).json()["items"]}
        assert "보청기 구입비 지원" in titles_for(["구입비"])
        assert "보청기 구입비 지원" in titles_for(["저소득 가정"])  # target_summary에서도 찾아야 함
        assert "보청기 구입비 지원" not in titles_for(["전혀다른말"])
    finally:
        async def clean(s):
            await s.execute(delete(WelfareProgram).where(WelfareProgram.program_id == pid))
            await s.commit()
        db_run(clean)
