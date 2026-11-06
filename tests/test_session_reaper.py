"""세션 만료 정리(app/core/session_reaper.py) — 대화 기록 삭제 실패와 로그.
DB·Redis 없이 만료된 세션 2개가 있는 상황을 만들어 확인한다(실제 세션을 끝내지 않기 위해)."""
import asyncio
import logging
import uuid
from types import SimpleNamespace

from app.ai import runtime
from app.core import session_reaper


class _FakeDb:
    def __init__(self, rows):
        self.rows = rows

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False

    async def execute(self, _query):
        return SimpleNamespace(scalars=lambda: SimpleNamespace(all=lambda: self.rows))

    async def commit(self):
        pass


def test_cleanup_failure_is_logged_and_other_sessions_still_cleared(monkeypatch, caplog):
    rows = [SimpleNamespace(session_id=uuid.uuid4(), member_id=None) for _ in range(2)]
    first, second = (str(r.session_id) for r in rows)
    cleared = []

    def clear(session_id):
        if session_id == first:
            raise RuntimeError("boom")
        cleared.append(session_id)
        return 1

    async def not_in_redis(_key):
        return 0

    monkeypatch.setattr(session_reaper, "SessionLocal", lambda: _FakeDb(rows))
    monkeypatch.setattr(session_reaper.redis_client, "exists", not_in_redis)
    monkeypatch.setattr(session_reaper, "write_audit", lambda *a, **k: None)
    monkeypatch.setattr(runtime, "clear_session_threads", clear)

    with caplog.at_level(logging.INFO, logger=session_reaper.logger.name):
        count = asyncio.run(session_reaper.reap_once())

    assert count == 2
    assert cleared == [second]   # 첫 세션이 실패해도 다음 세션은 지운다
    messages = [r.getMessage() for r in caplog.records]
    assert f"[session_reaper] sessions_expired count=2 end_reason=no_response sessions={first[:8]},{second[:8]}" in messages
    assert f"[session_reaper] thread_cleanup_failed session={first[:8]}" in messages
