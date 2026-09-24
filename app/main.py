import asyncio
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text

from app.api.router import api_router
from app.core.config import settings
from app.core.app_config import get_config
from app.core.db import SessionLocal, engine
from app.core.errors import register_error_handlers
from app.core.redis_client import redis_client
from app.core.session_reaper import reaper_loop


@asynccontextmanager
async def lifespan(app: FastAPI):
    # 만료된 세션을 1분마다 end_reason=no_response 로 끝낸다 (명세서 v15 「세션 만료」)
    reaper = asyncio.create_task(reaper_loop())
    yield
    reaper.cancel()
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


@app.get("/api/health", tags=["system"], summary="API-SYS-01 상태 점검")
async def health():
    """명세서 5.11: status · db · model_endpoint · sms_provider · seed_version · api_version"""
    result = {
        "status": "ok",
        "db": "ok",
        "redis": "ok",              # 명세서 필드 외 추가 (세션 저장소 점검)
        "model_endpoint": "mock",   # 모델 연동 전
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