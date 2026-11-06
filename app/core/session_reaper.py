"""만료된 세션 정리 (명세서 v15 1장 「세션 만료」).

세션은 마지막 호출 + 10분이 지나면 Redis 에서 사라져 SESSION_INVALID 가 된다. 그런데 DB 의 세션 행은 열린 채로
남으므로, 서버가 1분마다 만료된 세션을 찾아 end_reason = no_response 로 끝낸다. 이 세션의 AI 대화 기록도 함께 지운다
(다음 사람이 앞 사람의 대화를 볼 수 없게 하기 위함).
"""
import asyncio
import logging
from datetime import timedelta

from sqlalchemy import select

from app.core.audit import write_audit
from app.core.db import SessionLocal
from app.core.kiosk import session_key
from app.core.redis_client import redis_client
from app.models import KioskSession
from app.models.base import utcnow as _utcnow

# [백엔드 수정] 261106 로그 형식: [기능] 사건 키=값 (영어, 터미널에서 글자가 깨지지 않게). 역할·API 는 자동 표시(app/core/log_context.py)
logger = logging.getLogger(__name__)

INTERVAL_SEC = 60
# 방금 시작한 세션은 DB 행이 Redis 키보다 먼저 만들어지므로 잠깐 건너뛴다
GRACE = timedelta(seconds=60)


async def reap_once() -> int:
    """만료된 세션을 끝내고 그 개수를 돌려준다."""
    now = _utcnow()
    ended = []
    async with SessionLocal() as db:
        rows = (await db.execute(
            select(KioskSession).where(KioskSession.ended_at.is_(None),
                                       KioskSession.started_at < now - GRACE))).scalars().all()
        for s in rows:
            if await redis_client.exists(session_key(s.session_id)):
                continue   # 아직 살아 있는 세션
            s.ended_at = now
            s.end_reason = "no_response"
            write_audit(db, stage="SAVE", actor_type="SYSTEM", result="SUCCESS",
                        session_id=s.session_id, member_id=s.member_id,
                        target_type="kiosk_session", target_id=str(s.session_id))
            ended.append(str(s.session_id))
        await db.commit()

    if ended:
        logger.info("[session_reaper] sessions_expired count=%d end_reason=no_response sessions=%s",
                    len(ended), ",".join(sid[:8] for sid in ended))
        from app.ai.runtime import clear_session_threads
        # [백엔드 수정] 261106 한 세션에서 실패해도 나머지 세션의 대화 기록은 지우고, 실패한 세션을 로그에 남긴다
        for sid in ended:
            try:
                clear_session_threads(sid)
            except Exception:
                logger.warning("[session_reaper] thread_cleanup_failed session=%s", sid[:8], exc_info=True)
    return len(ended)


async def reaper_loop() -> None:
    while True:
        try:
            await reap_once()
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.warning("[session_reaper] reap_failed retry_in=%ds", INTERVAL_SEC, exc_info=True)
        await asyncio.sleep(INTERVAL_SEC)
