from fastapi import APIRouter

from app.api import auth, idle, notice

api_router = APIRouter(prefix="/api")
api_router.include_router(auth.router)
api_router.include_router(idle.router)
api_router.include_router(notice.router)