"""하이브리드 검색 1단계 — q(검색어) 필터를 SQL(pg_trgm ILIKE)로 옮긴 뒤의 동작 확인.
[백엔드 추가] 261125 — AI 요청(261125 하이브리드 검색 1단계). 지금까지 q 필터 자체를
직접 검증하는 테스트가 없었어서 새로 만든다: 공백 무시, 여러 검색어 OR, 공지는 최신
버전만 본다는 세 가지를 확인한다.

[백엔드 수정] 261125 — 8002처럼 실제 공지·복지 자료가 수백 건 있는 환경에서는 "마을회관"
같은 흔한 낱말로 비교하면 목록 API의 limit(최대 20)에 실제 자료가 먼저 차서 테스트가 만든
자료가 페이지 밖으로 밀려날 수 있다. 그래서 매번 무작위 토큰을 제목에 넣어 실제 자료와
절대 겹치지 않게 한다(자료가 몇 건이든 항상 재현되어야 하는 테스트라서).

[백엔드 수정] 261125 — 마을이 여러 개인 서버(8002)에서는 "이름순 첫 마을"이 kiosk(None)
세션이 실제로 속한 마을과 다를 수 있다(8002는 2개 마을 중 이름순 첫 마을이 실제 세션
마을이 아니었음) — 세션의 device_id로 실제 마을을 찾아야 한다."""
import uuid
from datetime import datetime, timedelta, timezone

from sqlalchemy import delete, select

from app.models.mvp import KioskDevice, KioskSession, Notice, NoticeTargetVillage, NoticeVersion, WelfareProgram
from tests.conftest import db_run


def _session_village_stmt(session_id: str):
    return (select(KioskDevice.village_id)
            .join(KioskSession, KioskSession.device_id == KioskDevice.device_id)
            .where(KioskSession.session_id == uuid.UUID(session_id)))


def _token() -> str:
    return "tok" + uuid.uuid4().hex[:10]  # 실제 자료와 절대 안 겹치는 무작위 낱말


def _split(token: str) -> str:
    return token[:6] + " " + token[6:]  # 중간에 띄어쓰기를 넣어 공백 무시 비교용 검색어로 만든다


def test_notice_q_ignores_spaces_and_matches_any_term(kiosk):
    k = kiosk(None)
    nid = uuid.uuid4()
    token = _token()
    title = f"{token} 마을회관 보수 공사 안내"

    async def add(s):
        home = (await s.execute(_session_village_stmt(k.session_id))).scalars().first()
        s.add(Notice(notice_id=nid, provider_org="테스트", status="PUBLISHED"))
        await s.flush()
        s.add(NoticeVersion(notice_version_id=uuid.uuid4(), notice_id=nid, version_no=1,
                            category_code="NOTICE", title=title,
                            publish_start=datetime.now(timezone.utc) - timedelta(hours=1)))
        s.add(NoticeTargetVillage(notice_id=nid, village_id=home))
        await s.commit()
    db_run(add)
    try:
        titles_for = lambda q: {i["title"] for i in k.get(
            "/notices", params={"limit": 20, "q": q}).json()["items"]}
        # 검색어에 공백이 있어도(토큰 중간에 띄어쓰기) 제목의 토큰과 맞아야 한다
        assert title in titles_for([_split(token)])
        # 여러 검색어 중 하나만 맞아도(OR) 포함되어야 한다
        assert title in titles_for(["이상한검색어", token])
        # 아예 안 맞는 검색어면 빠져야 한다
        assert title not in titles_for(["전혀다른말" + uuid.uuid4().hex[:6]])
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
    old_token, new_token = _token(), _token()
    old_title, new_title = f"{old_token} 행사", f"{new_token} 행사"

    async def add(s):
        home = (await s.execute(_session_village_stmt(k.session_id))).scalars().first()
        s.add(Notice(notice_id=nid, provider_org="테스트", status="PUBLISHED"))
        await s.flush()
        s.add(NoticeVersion(notice_version_id=uuid.uuid4(), notice_id=nid, version_no=1,
                            category_code="NOTICE", title=old_title,
                            publish_start=datetime.now(timezone.utc) - timedelta(hours=2)))
        s.add(NoticeVersion(notice_version_id=uuid.uuid4(), notice_id=nid, version_no=2,
                            category_code="NOTICE", title=new_title,
                            publish_start=datetime.now(timezone.utc) - timedelta(hours=1)))
        s.add(NoticeTargetVillage(notice_id=nid, village_id=home))
        await s.commit()
    db_run(add)
    try:
        titles_for = lambda q: {i["title"] for i in k.get(
            "/notices", params={"limit": 20, "q": q}).json()["items"]}
        assert new_title in titles_for([new_token])
        assert old_title not in titles_for([old_token])  # 옛 버전 제목으론 못 찾아야 함
        # q 없을 때도 최신 버전만 보여야 하지만, 실제 자료가 많은 서버에서는 20건 제한에
        # 걸려 최신순 목록 1페이지 안에 이 테스트 공지가 없을 수도 있어(무관한 자료 때문) 그
        # 경우는 건너뛴다 — 있을 때는 반드시 new_title이어야 하고 old_title이면 안 된다.
        no_q_titles = titles_for([])
        if old_title in no_q_titles or new_title in no_q_titles:
            assert new_title in no_q_titles and old_title not in no_q_titles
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
    title_token, summary_token = _token(), _token()
    title = f"{title_token} 보청기 구입비 지원"

    async def add(s):
        s.add(WelfareProgram(program_id=pid, title=title, status="ACTIVE",
                             target_summary=f"저소득 가정 노인 {summary_token}", is_virtual=True,
                             as_of=datetime.now(timezone.utc)))
        await s.commit()
    db_run(add)
    try:
        titles_for = lambda q: {i["title"] for i in k.get(
            "/welfare-programs", params={"limit": 20, "q": q}).json()["items"]}
        assert title in titles_for([_split(title_token)])
        assert title in titles_for([summary_token])  # target_summary에서도 찾아야 함
        assert title not in titles_for(["전혀다른말" + uuid.uuid4().hex[:6]])
    finally:
        async def clean(s):
            await s.execute(delete(WelfareProgram).where(WelfareProgram.program_id == pid))
            await s.commit()
        db_run(clean)
