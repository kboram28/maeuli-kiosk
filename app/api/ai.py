from fastapi import APIRouter
from pydantic import BaseModel

from app.ai.runtime import chat_once
from app.api.tts import TtsOut, synthesize
from app.core.errors import AppError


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
    # [백엔드 연동] true 면 응답 문장을 음성으로 합성해 audio 로 함께 돌려줌
    tts: bool = False


class AIChatOut(BaseModel):
    response: str
    selected_agent: str | None = None
    should_end: bool = False
    audio: TtsOut | None = None  # tts=true 요청일 때만. 합성에 실패하면 null (자막으로 대체)


@router.post("/chat", response_model=AIChatOut)
def chat(data: AIChatIn):
    result = chat_once(
        member_id=data.member_id,
        text=data.message,
        thread_id=data.thread_id,
        session_id=data.session_id,
        session_token=data.session_token,
    )

    response_text = result.get("response", "")

    # [백엔드 연동] 음성 합성 실패는 대화 자체를 실패시키지 않는다
    audio = None
    if data.tts and response_text:
        try:
            audio = synthesize(response_text)
        except AppError:
            audio = None

    return AIChatOut(
        response=response_text,
        selected_agent=result.get("selected_agent"),
        should_end=result.get("should_end", False),
        audio=audio,
    )
