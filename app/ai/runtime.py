# app/ai/runtime.py

from app.ai.graph import app


def chat_once(  # 텍스트/음성
    # [백엔드 수정] 비회원은 member_id=None, 회원은 UUID 문자열이 들어옴 (백엔드가 세션으로 판별해서 전달)
    member_id: int | str | None, text: str, thread_id: str,
    session_token: str | None = None, 
    user_profile: dict | None = None,
    session_id: str | None = None,  # [백엔드 수정] 백엔드 공지 API 호출용 세션 ID 추가
    callbacks: list | None = None,  # [AI 추가] 261012 로컬 실행 기록(app/ai/local_trace.py) 등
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
            "speech": None,  # [AI 추가] 261016 대화 기록에 남은 앞 턴의 읽기 문장이 이번 답에 섞이지 않게 매 턴 비운다
        },
        config={
            "configurable": {
                "thread_id": thread_id
            },
            **({"callbacks": callbacks} if callbacks else {}),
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


# [백엔드 수정] 세션이 끝나면 그 세션의 대화 기록을 지운다 (다음 사람이 앞 사람의 대화를 볼 수 없게 함).
# /api/ai/chat 이 대화 기록 ID 를 "{session_id}:{thread_id}" 로 만들어 쓰므로 접두사로 찾아서 지운다.
def clear_session_threads(session_id: str) -> int:
    checkpointer = app.checkpointer
    prefix = f"{session_id}:"
    thread_ids = [t for t in list(checkpointer.storage) if str(t).startswith(prefix)]
    for thread_id in thread_ids:
        checkpointer.delete_thread(thread_id)
    return len(thread_ids)
