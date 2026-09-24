# [백엔드 수정] .env 의 OPENAI_API_KEY 등을 읽기 위해 추가 (os 와 load_dotenv 는 이 목적의 import)
import os

from dotenv import load_dotenv
from langchain.chat_models import init_chat_model

# [백엔드 수정] 서버(도커) 실행 시 .env 환경변수를 불러오기 위해 추가
load_dotenv()

model = init_chat_model(
    "gpt-5.6-luna",
    model_provider="openai",
    temperature=0,
)