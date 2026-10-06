# [백엔드 수정] .env 의 OPENAI_API_KEY 등을 읽기 위해 추가 (os 와 load_dotenv 는 이 목적의 import)
import os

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