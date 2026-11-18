# [백엔드 수정] .env 의 OPENAI_API_KEY 등을 읽기 위해 추가 (os 와 load_dotenv 는 이 목적의 import)
import os

# [백엔드 추가] 261118 check_model_endpoint 에서 사용 (asyncio.wait_for 타임아웃, 캐시 시각 측정)
import asyncio
import time

from dotenv import load_dotenv
from langchain.chat_models import init_chat_model
from langchain_teddynote import logging as teddynote_logging  # [AI 추가] 261006

# [백엔드 수정] 서버(도커) 실행 시 .env 환경변수를 불러오기 위해 추가
load_dotenv()

# [AI 추가] 261006
teddynote_logging.langsmith("M-AI")

model = init_chat_model(
    "gpt-5.6-luna",
    model_provider="openai",
    temperature=0,
    # [AI 수정] 260929 라우팅·추출·짧은 답변만 하므로 추론을 끈다 (응답 속도 개선). 이 모델의 최저값은 "none" ("minimal" 미지원)
    reasoning_effort="none",
)

# [백엔드 추가] 261118 /api/health 의 model_endpoint 용 — OpenAI 에 가벼운 호출(models.list)로 실제 연결을 확인하고
# 결과를 5분간 캐시한다 (모델 담당자 요청 FE-F27, b안: 매번 호출하면 비용·지연 발생하므로 캐시)
_model_health_cache: dict = {"status": None, "checked_at": 0.0}
_MODEL_HEALTH_TTL_SEC = 300


async def check_model_endpoint() -> str:
    now = time.monotonic()
    cached_status = _model_health_cache["status"]
    if cached_status is not None and now - _model_health_cache["checked_at"] < _MODEL_HEALTH_TTL_SEC:
        return cached_status

    status = "error"
    try:
        from openai import AsyncOpenAI

        client = AsyncOpenAI()
        await asyncio.wait_for(client.models.list(), timeout=5)
        status = "ok"
    except Exception:
        status = "error"

    _model_health_cache["status"] = status
    _model_health_cache["checked_at"] = now
    return status