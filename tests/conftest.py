"""통합 테스트 공통 도구.

떠 있는 서버(기본 http://localhost:8000/api)와 DB 를 실제로 쓴다. 컨테이너 안에서 실행한다:
  docker compose exec api python -m pytest
테스트가 만든 자료는 각 테스트가 되돌린다. 시연 모집(HR-DEMO01)은 테스트 뒤에 보고 전 상태로 돌려놓는다.
"""
import asyncio
import os
import uuid
from contextlib import contextmanager
from datetime import date, datetime, timedelta, timezone

import httpx
import pytest
from sqlalchemy import delete, select

from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from app.core.config import settings
from app.models import AppConfig, Member
from app.models.mvp import HelpApplication, HelpRequest, HelpRequestEvent

BASE = os.environ.get("TEST_BASE_URL", "http://localhost:8000/api")
KIOSK = {"X-Kiosk-Key": "dev-kiosk-key"}
# [백엔드 수정] 261022 — 로그인이 생년월일에서 전화번호로 바뀜(팀 결정). scripts/seed.py와 같은 값.
PARK = ("01011112222", "5182")     # 박순자
LEE = ("01033334444", "6039")      # 이만석
KIM = ("01022223333", "3947")      # 김영수


# [백엔드 추가] 261106 — 테스트 출력이 실제 로그 파일(logs/backend, logs/all)에 섞이지 않게 한다
@pytest.fixture(autouse=True, scope="session")
def _separate_log_files(tmp_path_factory):
    from app.core import log_context
    log_context._BACKEND_FILE._folder = tmp_path_factory.mktemp("backend_logs")
    log_context._ALL_FILE._folder = tmp_path_factory.mktemp("all_logs")


def face_proof(mode: str, embedding: list[float], *, ts: int | None = None, nonce: str | None = None) -> dict:
    """[백엔드 추가] 261222 — 보안 점검 B: 카메라 프로그램(face/camera_server.py)과 같은 서명을 만든다.
    서버와 같은 FACE_CAMERA_SECRET(.env)을 쓰므로 컨테이너 안에서 실행해야 한다."""
    import secrets
    import time
    from app.core.face_proof import sign
    ts = int(time.time()) if ts is None else ts
    nonce = nonce or secrets.token_hex(16)
    return {"ts": ts, "nonce": nonce, "sig": sign(settings.face_camera_secret, mode, ts, nonce, embedding)}


def db_run(coro_fn):
    """DB 를 직접 만지는 도우미: db_run(async def f(s): ...)
    호출마다 새 이벤트 루프를 쓰므로 연결 풀을 두지 않는다(NullPool)."""
    async def _go():
        engine = create_async_engine(settings.database_url, poolclass=NullPool)
        try:
            async with async_sessionmaker(engine, expire_on_commit=False)() as s:
                return await coro_fn(s)
        finally:
            await engine.dispose()
    return asyncio.run(_go())


class Kiosk:
    """세션 하나. 회원이면 본인 확인까지 한다."""
    def __init__(self, client: httpx.Client, who: tuple[str, str] | None):
        self.c = client
        b = client.post("/sessions", json={}, headers=KIOSK).json()
        self.session_id = b["session_id"]
        self.h = {**KIOSK, "Authorization": "Bearer " + b["session_token"]}
        if who:
            r = client.post(f"/sessions/{self.session_id}/identity/verification",
                            json={"phone": who[0], "pin": who[1]}, headers=self.h)
            assert r.status_code == 200, r.text

    def get(self, path, **kw): return self.c.get(path, headers=self.h, **kw)
    def post(self, path, **kw): return self.c.post(path, headers=self.h, **kw)
    def put(self, path, **kw): return self.c.put(path, headers=self.h, **kw)
    def patch(self, path, **kw): return self.c.patch(path, headers=self.h, **kw)
    def delete(self, path, **kw): return self.c.delete(path, headers=self.h, **kw)

    def end(self):
        self.c.post(f"/sessions/{self.session_id}/end", json={"end_reason": "button"}, headers=self.h)


@pytest.fixture(scope="session")
def client():
    with httpx.Client(base_url=BASE, timeout=30) as c:
        yield c


@contextmanager
def _kiosk(client, who):
    k = Kiosk(client, who)
    try:
        yield k
    finally:
        k.end()


@pytest.fixture
def kiosk(client):
    """kiosk(PARK) → 박순자로 본인 확인한 세션. kiosk(None) → 비회원."""
    opened: list[Kiosk] = []

    def make(who=None):
        k = Kiosk(client, who)
        opened.append(k)
        return k
    yield make
    for k in opened:
        k.end()


def member_id(who: tuple[str, str]) -> str:
    """who[0]은 이제 전화번호([백엔드 수정] 261022) — phone이 암호화 저장이라 복호화해서 찾는다."""
    async def f(s):
        from app.core.crypto import decrypt_text
        rows = (await s.execute(select(Member))).scalars().all()
        return str(next((m.member_id for m in rows if m.phone and decrypt_text(m.phone) == who[0]), None))
    return db_run(f)


@pytest.fixture
def make_request():
    """DB 에 모집과 지원을 직접 만든다 (마감 시각을 마음대로 정하기 위해). 테스트가 끝나면 지운다."""
    created: list[str] = []

    def make(requester, applicants=(), deadline_in_sec=3600, work_days=3, status="RECRUITING",
             headcount=5):
        rid = "HR-T" + uuid.uuid4().hex[:8]
        now = datetime.now(timezone.utc)
        ids = []
        requester_id = member_id(requester)              # 비동기 안에서 db_run 을 부르지 않도록 미리 구한다
        applicant_ids = [member_id(w) for w in applicants]

        async def f(s):
            s.add(HelpRequest(
                help_request_id=rid, request_version=1, work_date=date.today() + timedelta(days=work_days),
                time_slot_code="MORNING", time_slot_label="오전", place="테스트 장소", task="테스트 일손",
                task_type="ETC", headcount=headcount, applied_count=len(applicants),
                request_status_code=status, request_status_label="x",
                apply_deadline_at=now + timedelta(seconds=deadline_in_sec),
                requester_member_id=requester_id, updated_at=now))
            await s.flush()
            for who_id in applicant_ids:
                aid = f"HA-T{uuid.uuid4().hex[:8]}"
                ids.append(aid)
                s.add(HelpApplication(application_id=aid, help_request_id=rid,
                                      applicant_member_id=who_id, applied_request_version=1,
                                      application_status="CONFIRMED", applied_at=now, updated_at=now))
            await s.commit()
        db_run(f)
        created.append(rid)
        return rid, ids
    yield make

    async def cleanup(s):
        for rid in created:
            await s.execute(delete(HelpRequestEvent).where(HelpRequestEvent.help_request_id == rid))
            await s.execute(delete(HelpApplication).where(HelpApplication.help_request_id == rid))
            await s.execute(delete(HelpRequest).where(HelpRequest.help_request_id == rid))
        await s.commit()
    db_run(cleanup)


def set_config(key: str, value: str | None):
    async def f(s):
        row = await s.get(AppConfig, key)
        if value is None:
            if row:
                await s.delete(row)
        elif row:
            row.config_value = value
        else:
            s.add(AppConfig(config_key=key, config_value=value, description=key))
        await s.commit()
    db_run(f)


@pytest.fixture
def demo_completion():
    """결과 보고 시연 모집을 보고 전 상태로 두고 시작하고, 끝나면 다시 되돌린다."""
    from scripts.demo_completion import reset_demo_completion
    async def reset(s): return await reset_demo_completion(s)
    db_run(reset)
    yield "HR-DEMO01"
    db_run(reset)
    set_config("help.allow_completion_before_work_date", None)
