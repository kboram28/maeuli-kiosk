from fastapi import APIRouter

from app.api import auth, idle

# 명세서 v14: 모든 경로는 /api 로 시작합니다 (버전 접두어 없음)
api_router = APIRouter(prefix="/api")
api_router.include_router(auth.router)
api_router.include_router(idle.router)