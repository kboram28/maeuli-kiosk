from fastapi import APIRouter

from app.api import ai, auth, idle, notice, pumasi

api_router = APIRouter(prefix="/api")

api_router.include_router(auth.router)
api_router.include_router(idle.router)
api_router.include_router(notice.router)
api_router.include_router(ai.router)
api_router.include_router(pumasi.router)
