import os

from dotenv import load_dotenv
from langchain.chat_models import init_chat_model

load_dotenv()

model = init_chat_model(
    "gpt-5.6-luna",
    model_provider="openai",
    temperature=0,
)