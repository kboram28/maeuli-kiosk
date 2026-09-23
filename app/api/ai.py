from fastapi import APIRouter
from pydantic import BaseModel

from app.ai.runtime import chat_once


router = APIRouter(
    prefix="/ai",
    tags=["ai"],
)


class AIChatIn(BaseModel):
    member_id: int
    message: str
    thread_id: str
    # [백엔드 연동] 세션 시작(SES-01)에서 받은 값. 모델이 공지 등 세션 필요 API 를 호출할 때 사용
    session_id: str | None = None
    session_token: str | None = None


class AIChatOut(BaseModel):
    response: str
    selected_agent: str | None = None
    should_end: bool = False


@router.post("/chat", response_model=AIChatOut)
def chat(data: AIChatIn):
    result = chat_once(
        member_id=data.member_id,
        text=data.message,
        thread_id=data.thread_id,
        session_id=data.session_id,
        session_token=data.session_token,
    )

    return AIChatOut(
        response=result.get("response", ""),
        selected_agent=result.get("selected_agent"),
        should_end=result.get("should_end", False),
    )