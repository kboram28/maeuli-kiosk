import asyncio
from contextlib import asynccontextmanager

from app.core.log_time import install_log_time  # [AI 추가] 261105 docker 로그 줄마다 시각

install_log_time()  # [AI 추가] 261105 다른 모듈이 import 되며 찍는 줄에도 시각이 붙게 가장 먼저 부른다

from app.core.log_context import install_print_context  # [백엔드 추가] 261106 print 줄에도 역할·API 표시

install_print_context()  # [백엔드 추가] 261106

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text

from app.ai.perf_log import install_perf, perf_middleware  # [AI 추가] 261027 AI-029 처리시간 계측 (PERF_LOG)
from app.api.router import api_router
from app.core.config import settings
from app.core.app_config import get_config
from app.core.db import SessionLocal, engine
from app.core.errors import register_error_handlers
from app.core.redis_client import redis_client
from app.core.access_log import access_log_middleware  # [AI 추가] 261106
from app.core.run_info import log_run_info  # [AI 추가] 261106 시험 회차·환경·버전
from app.core.session_reaper import reaper_loop
from app.core.welfare_refresher import welfare_refresh_loop  # [백엔드 추가] 261105 BE-060

log_run_info()  # [AI 추가] 261106 시작할 때 docker 로그에 [run] run_id·env·version 한 줄


@asynccontextmanager
async def lifespan(app: FastAPI):
    # 만료된 세션을 1분마다 end_reason=no_response 로 끝낸다 (명세서 v15 「세션 만료」)
    reaper = asyncio.create_task(reaper_loop())
    # 복지 혜택을 주기적으로(기본 24시간마다) 다시 받아 DB에 반영한다 (BE-060)
    welfare_refresher = asyncio.create_task(welfare_refresh_loop())
    yield
    reaper.cancel()
    welfare_refresher.cancel()
    await engine.dispose()
    await redis_client.aclose()


# Caddy가 /api/* 만 백엔드로 보내므로 문서도 /api 아래에 둡니다
app = FastAPI(title="M-AI 마을이 API", version="2.0", lifespan=lifespan,
              docs_url="/api/docs", openapi_url="/api/openapi.json", redoc_url=None)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

register_error_handlers(app)
app.include_router(api_router)

# [AI 추가] 261027 AI-029 처리시간 계측. PERF_LOG=true 이고 X-Trace-Id 가 붙은 요청만 기록한다 (app/ai/perf_log.py)
install_perf(engine.sync_engine)

# # 백엔드 담당 로그 # #
app.middleware("http")(perf_middleware)
app.middleware("http")(access_log_middleware)  # [AI 추가] 261106 요청마다 [http] 메서드·경로·상태 코드·처리 시간·세션·오류 코드 한 줄 (app/core/access_log.py). 마지막에 달아 가장 바깥에서 잰다
# # 백엔드 담당 로그 # #

@app.get("/api/health", tags=["system"], summary="API-SYS-01 상태 점검")
async def health():
    """명세서 5.11: status · db · model_endpoint · sms_provider · seed_version · api_version"""
    from app.ai.llm import check_model_endpoint  # 261118 AI-013 모델 담당자 요청(FE-F27) b안: 실제 OpenAI 연결 확인(5분 캐시)

    result = {
        "status": "ok",
        "db": "ok",
        "redis": "ok",              # 명세서 필드 외 추가 (세션 저장소 점검)
        "model_endpoint": await check_model_endpoint(),
        "sms_provider": "mock",     # 문자 연동 전
        "seed_version": None,
        "api_version": "2.0",
    }
    try:
        async with SessionLocal() as db:
            await db.execute(text("SELECT 1"))
            result["seed_version"] = await get_config(db, "seed.version")
    except Exception:
        result.update(db="error", status="degraded")
    try:
        await redis_client.ping()
    except Exception:
        result.update(redis="error", status="degraded")
    return result