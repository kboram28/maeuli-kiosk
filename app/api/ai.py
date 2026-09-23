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
    )

    return AIChatOut(
        response=result.get("response", ""),
        selected_agent=result.get("selected_agent"),
        should_end=result.get("should_end", False),
    )