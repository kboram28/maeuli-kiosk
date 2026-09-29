import requests
from fastapi import APIRouter, Depends
from pydantic import BaseModel

from app.ai.runtime import chat_once
from app.ai.services.backend_client import (
    BackendUserError,
    current_kiosk_key,
    current_session_token,
)
from app.api.tts import TtsOut, get_speech
from app.core.errors import AppError
from app.core.kiosk import (
    authorization_scheme,
    get_session_by_token,
    is_member,
    x_kiosk_key_scheme,
)


router = APIRouter(
    prefix="/ai",
    tags=["ai"],
)


class AIChatIn(BaseModel):
    # [회원/비회원] member_id 는 무시된다(모델 호환용으로만 남김).
    # 회원 여부와 회원 ID 는 세션 토큰의 본인 확인 상태로만 정한다 (클라이언트가 보낸 값을 믿지 않음).
    member_id: str | int | None = None
    message: str
    # 대화 이름. 안 보내면 세션당 하나의 대화로 이어진다 (프론트가 따로 만들지 않아도 됨)
    thread_id: str | None = None
    # 세션 시작(SES-01)에서 받은 값. Authorization: Bearer 헤더로 보내도 된다.
    session_id: str | None = None
    session_token: str | None = None
    # true 면 응답 문장을 음성으로 합성해 audio 로 함께 돌려줌
    tts: bool = False


class AIChatOut(BaseModel):
    response: str
    selected_agent: str | None = None
    should_end: bool = False
    action: str | None = None  # [AI 추가] 260929 프론트엔드에 전달할 명령. 예) OPEN_IDENTITY: 본인 확인 화면을 띄움 (생년월일·비밀번호는 화면에서 받아 ACC-03 호출)
    is_member: bool = False       # 이 대화가 본인 확인을 마친 회원 대화인지
    audio: TtsOut | None = None  # tts=true 요청일 때만. 합성에 실패하면 null (자막으로 대체)


@router.post("/chat", response_model=AIChatOut)
async def chat(
    data: AIChatIn,
    authorization: str | None = Depends(authorization_scheme),
    x_kiosk_key: str | None = Depends(x_kiosk_key_scheme),
):
    # 1) 세션 확인: 토큰(본문 또는 헤더)으로 세션을 찾는다. 세션이 없으면 비회원 대화.
    token = data.session_token or (
        authorization[7:].strip() if authorization and authorization.startswith("Bearer ") else None
    )
    state = await get_session_by_token(f"Bearer {token}", x_kiosk_key) if token else None
    if state and data.session_id and state["session_id"] != data.session_id:
        state = None  # 토큰과 세션 ID 가 짝이 맞지 않으면 세션으로 인정하지 않음

    member = is_member(state)
    member_id = state["member_id"] if member else None   # 비회원은 None

    # 2) 대화 기록(thread)은 세션별로 분리한다 → 다른 사람이 같은 thread_id 를 써도 기록이 섞이지 않음
    thread_id = f"{state['session_id']}:{data.thread_id or 'main'}" if state else f"anon:{data.thread_id or 'main'}"

    # 3) 모델은 동기 코드라 스레드에서 실행하고, 이 대화의 세션 토큰을 모델의 백엔드 호출에 전달한다
    from fastapi.concurrency import run_in_threadpool

    def run():
        current_session_token.set(state["token"] if state else None)
        current_kiosk_key.set(x_kiosk_key)
        return chat_once(
            member_id=member_id,
            text=data.message,
            thread_id=thread_id,
            session_id=state["session_id"] if state else None,
            session_token=state["token"] if state else None,
            user_profile={"is_member": member, "member_id": member_id},
        )

    try:
        result = await run_in_threadpool(run)
        response_text = result.get("response", "")
        selected_agent = result.get("selected_agent")
        should_end = result.get("should_end", False)
        action = result.get("action")  # [AI 추가] 260929
    except BackendUserError as e:
        # 백엔드가 사용자에게 알려 주라고 한 오류(회원 전용, 마감, 중복 지원 등)는 대화 응답으로 돌려준다
        response_text, selected_agent, should_end, action = e.message, None, False, None  # [AI 수정] 260929
    except requests.RequestException:
        response_text = "잠시 문제가 생겼어요. 조금 뒤 다시 말씀해 주세요."
        selected_agent, should_end, action = None, False, None  # [AI 수정] 260929

    # 음성 합성 실패는 대화 자체를 실패시키지 않는다
    audio = None
    if data.tts and response_text:
        try:
            audio = await get_speech(response_text)
        except AppError:
            audio = None

    return AIChatOut(
        response=response_text,
        selected_agent=selected_agent,
        should_end=should_end,
        action=action,  # [AI 추가] 260929
        is_member=member,
        audio=audio,
    )
