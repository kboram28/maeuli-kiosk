"""복지 혜택 자동 갱신 스케줄러 (BE-060 — 복지 혜택 자동 갱신 스케줄러 서버 등록).

지금까지는 `scripts/refresh_welfare_yeongam.sh`(수집 → 지원조건 구조화 → DB 들여오기, 3단계)가
있었지만 이걸 실제로 "언제마다 돌릴지" 등록하는 부분이 없었다 — 주석에 "호스트 crontab에
설치"라고만 적혀 있고 실제로 설치된 곳이 없었다(운영 서버에도 crontab 등록 없음).

세션 만료 정리(session_reaper.py)와 같은 방식 — 새 라이브러리(celery·APScheduler)를 더하지
않고, 서버 프로세스 자신이 백그라운드로 주기적으로 깨어나 실행한다. app/main.py의 lifespan에서
reaper_loop와 나란히 시작한다.

refresh_welfare_yeongam.sh의 원칙을 그대로 따른다 — 수집이 실패하면(인증 오류 등) 구조화·DB
반영은 하지 않고 그 자리에서 멈춘다. 오래된 자료가 남는 게 빈 자료보다 낫다.

설정값(app_config, welfare.refresh_* — DB에서 바로 켜고 끌 수 있다):
  welfare.refresh_enabled         기본 true. false로 두면 갱신을 돌지 않는다(그래도 서버는 뜬다).
  welfare.refresh_interval_hours  기본 24(하루 한 번).
"""
import asyncio
import logging
import os

from app.core.app_config import DEFAULTS, get_config_bool, get_config_int
from app.core.db import SessionLocal

logger = logging.getLogger(__name__)


async def refresh_welfare_once() -> bool:
    """복지 혜택을 한 번 갱신한다(수집 → 구조화 → DB 반영). 끝까지 갔으면 True,
    수집·구조화 실패로 중간에 멈췄으면 False(DB는 손대지 않음)."""
    # 무거운 임포트(urllib 등)를 쓰는 스크립트라 호출 시점에 들여온다 — 앱 시작을 느리게 하지 않음
    from scripts import collect_yeongam_benefits, structure_welfare_eligibility
    from scripts.import_welfare_yeongam import PLAIN_FILE, STRUCTURED_FILE
    from scripts.import_welfare_yeongam import main as import_main

    # 세 스크립트는 전부 동기(urllib·파일 입출력)라 이벤트 루프를 막지 않게 스레드에서 돌린다
    collect_code = await asyncio.to_thread(collect_yeongam_benefits.main, [])
    if collect_code != 0:
        logger.warning("[welfare_refresh] 수집 실패(exit=%d) — 구조화·DB 반영 건너뜀", collect_code)
        return False

    structure_code = await asyncio.to_thread(structure_welfare_eligibility.main, [])
    if structure_code != 0:
        logger.warning("[welfare_refresh] 구조화 실패(exit=%d) — DB 반영 건너뜀", structure_code)
        return False

    path = STRUCTURED_FILE if os.path.exists(STRUCTURED_FILE) else PLAIN_FILE
    await import_main(path)
    logger.info("[welfare_refresh] 복지 혜택 갱신 완료(%s)", path)
    return True


async def welfare_refresh_loop() -> None:
    while True:
        # [백엔드 수정] 261106 — BE-060: 설정 읽기(DB 조회)가 try 밖에 있어서 여기서 오류가 나면
        # 이 루프(백그라운드 태스크)가 그대로 죽어 다음 주기가 영영 안 돌았다. 설정 읽기도 try 안으로
        # 넣고, 실패하면 기본 주기(24시간)로 쉬었다가 다음 루프에서 다시 시도한다.
        interval_hours = int(DEFAULTS["welfare.refresh_interval_hours"])
        try:
            async with SessionLocal() as db:
                enabled = await get_config_bool(db, "welfare.refresh_enabled")
                interval_hours = await get_config_int(db, "welfare.refresh_interval_hours")
            if enabled:
                await refresh_welfare_once()
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.warning("[welfare_refresh] 갱신 중 예상 못 한 오류", exc_info=True)
        await asyncio.sleep(max(1, interval_hours) * 3600)
