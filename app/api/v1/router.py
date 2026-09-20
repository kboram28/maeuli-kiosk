from fastapi import APIRouter

api_v1 = APIRouter(prefix="/api/v1")

# MVP API를 여기에 하나씩 붙입니다.
# from app.api.v1 import auth
# api_v1.include_router(auth.router, prefix="/auth", tags=["auth"])