# app/ai/runtime.py

from app.ai.graph import app


def chat_once(  # 텍스트/음성
    # [백엔드 수정] 비회원은 member_id=None, 회원은 UUID 문자열이 들어옴 (백엔드가 세션으로 판별해서 전달)
    member_id: int | str | None, text: str, thread_id: str,
    session_token: str | None = None, 
    user_profile: dict | None = None,
    session_id: str | None = None,  # [백엔드 수정] 백엔드 공지 API 호출용 세션 ID 추가
):
    result = app.invoke(
        {
            "input_mode": "TEXT",
            "user_message": text,
            "member_id": member_id,
            "session_token": session_token,
            "session_id": session_id,  # [백엔드 수정]
            "user_profile": user_profile,
            "response": "",
        },
        config={
            "configurable": {
                "thread_id": thread_id
            }
        },
    )

    return result

def touch_once(  # 터치
    member_id: int, touch_action: str, thread_id: str,
    selected_id: str | None = None,
    selected_quantity: int | None = None,
    confirmed: bool | None = None,
):
    result = app.invoke(
        {
            "member_id": member_id,
            "input_mode": "TOUCH",
            "touch_action": touch_action,
            "selected_id": selected_id,
            "selected_quantity": selected_quantity,
            "confirmed": confirmed,
            "response": "",
        },
        config={
            "configurable": {
                "thread_id": thread_id
            }
        },
    )

    return result


def process_turn(state_input: dict, thread_id: str):  # 백엔드에 연동해서 실행
    return app.invoke(
        state_input,
        config={
            "configurable": {
                "thread_id": thread_id
            }
        }
    )
