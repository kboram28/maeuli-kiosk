from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text

from app.api.v1.router import api_v1
from app.core.config import settings
from app.core.db import engine
from app.core.errors import register_error_handlers
from app.core.redis_client import redis_client


@asynccontextmanager
async def lifespan(app: FastAPI):
    yield
    await engine.dispose()
    await redis_client.aclose()


app = FastAPI(title="M-AI 마을이 API", version="1.0.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

register_error_handlers(app)
app.include_router(api_v1)


@app.get("/api/health", tags=["system"])
async def health():
    """운영 점검용 (API-SYS-01). 버전 접두어 없이 고정."""
    result = {"status": "ok", "db": "ok", "redis": "ok"}
    try:
        async with engine.connect() as conn:
            await conn.execute(text("SELECT 1"))
    except Exception:
        result.update(db="fail", status="degraded")
    try:
        await redis_client.ping()
    except Exception:
        result.update(redis="fail", status="degraded")
    return result