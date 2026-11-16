# app/ai/runtime.py

from app.ai.graph import app
from app.ai.nodes.supervisor import flow_state_reset  # [AI 추가] 261027


def chat_once(  # 텍스트/음성
    # [백엔드 수정] 비회원은 member_id=None, 회원은 UUID 문자열이 들어옴 (백엔드가 세션으로 판별해서 전달)
    member_id: int | str | None, text: str, thread_id: str,
    session_token: str | None = None, 
    user_profile: dict | None = None,
    session_id: str | None = None,  # [백엔드 수정] 백엔드 공지 API 호출용 세션 ID 추가
    callbacks: list | None = None,  # [AI 추가] 261012 로컬 실행 기록(app/ai/local_trace.py) 등
    screen_context: dict | None = None,  # [AI 추가] 261029 지금 보고 있는 화면 {screen, record_id, version_no}. 해석은 각 기능이 한다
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
            "market_reorder": None,  # [AI 추가] 261105 재구매 결과는 그 턴에만 보낸다 (다음 일반 주문 확인에 지난 재구매 정보가 실리지 않게)
            "searched_ids": None,  # [AI 추가] 261110 검색 결과는 그 턴에만 보낸다 (다음 턴 응답에 지난 검색 목록이 실리지 않게)
            "searched_keywords": None,  # [AI 추가] 261115 검색어도 그 턴에만 보낸다
            "searched_items": None,  # [AI 추가] 261116 통합 검색 결과도 그 턴에만 보낸다
            "market_opened": None,  # [AI 추가] 261115 공동구매를 연 턴 표시도 그 턴에만 쓴다 (다음 턴 되묻기가 D-01 로 튀지 않게)
            "screen_context": screen_context,  # [AI 추가] 261029 이번 턴의 화면이라 매 턴 덮어쓴다 (안 보내면 None)
        },
        config={
            "configurable": {
                "thread_id": thread_id
            },
            **({"callbacks": callbacks} if callbacks else {}),
        },
    )

    return result


# [AI 추가] 261027 처리 못 한 오류가 난 대화는 진행 중이던 기능 상태를 비운다 (AI-T-006).
# 남은 상태 때문에 같은 오류가 반복되지 않게 하고, 다시 말하면 처음부터 시작하게 한다.
# 돌려주는 값: 오류 나기 전 진행 중이던 기능 이름(안내 문구용)
def reset_flow_after_error(thread_id: str) -> str | None:
    config = {"configurable": {"thread_id": thread_id}}
    try:
        active_flow = app.get_state(config).values.get("active_flow")
        app.update_state(config, {**flow_state_reset(), "active_flow": None})
        return active_flow
    except Exception:
        # 상태를 고칠 수 없으면 이 대화 기록을 통째로 지워서라도 다음 턴을 깨끗하게 시작한다
        app.checkpointer.delete_thread(thread_id)
        return None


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
