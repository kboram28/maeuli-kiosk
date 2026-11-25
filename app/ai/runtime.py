# app/ai/runtime.py

import logging

from app.ai.graph import app
from app.ai.nodes.supervisor import flow_state_reset  # [AI 추가] 261027

logger = logging.getLogger(__name__)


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
            "kiosk_command": None,  # [AI 추가] 261123 이번 턴 명령도 매 턴 비운다 (supervisor 를 거치지 않는 재질문 턴에 지난 턴의 VOLUME_UP 등이 섞여 나가지 않게)
            "market_reorder": None,  # [AI 추가] 261105 재구매 결과는 그 턴에만 보낸다 (다음 일반 주문 확인에 지난 재구매 정보가 실리지 않게)
            "searched_ids": None,  # [AI 추가] 261110 검색 결과는 그 턴에만 보낸다 (다음 턴 응답에 지난 검색 목록이 실리지 않게)
            "searched_keywords": None,  # [AI 추가] 261115 검색어도 그 턴에만 보낸다
            "searched_items": None,  # [AI 추가] 261116 통합 검색 결과도 그 턴에만 보낸다
            "all_notices": None,  # [AI 추가] 261125 이번 턴에 받은 공지 전체도 그 턴에만 쓴다 (다음 턴에는 새로 받는다)
            "searched_product_ids": None,  # [AI 추가] 261125 장터 검색 결과도 그 턴에만 보낸다 (FE 가 다음 턴 null 이어도 목록을 유지한다)
            "searched_help_ids": None,  # [AI 추가] 261120 품앗이 지원 후보도 그 턴에만 보낸다 (FE 가 다음 턴 null 이어도 목록을 유지한다)
            "market_removed_items": None,  # [AI 추가] 261123 장바구니에서 뺀 상품도 그 턴에만 말한다 (다음 턴에 「휴지를 뺐어요」가 또 나오지 않게)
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


# [백엔드 추가] 261116 — PM-018: 화면 무입력(no_touch)·서버 무응답(no_response) 두 종료 경로 모두
# AI 대화 정리 결과를 audit_log 에 남긴다(같은 session_id 라 세션 종료 기록과 짝지어 조회 가능).
# 정리 자체가 실패하거나, 그 결과를 감사 로그에 남기는 것 자체가 실패해도 예외를 밖으로 던지지 않는다 —
# 세션 종료(end_session API 응답·session_reaper 의 다음 세션 처리)는 이것과 무관하게 계속돼야 한다.
async def clear_session_threads_and_audit(db, session_id, member_id=None) -> None:
    from app.core.audit import write_audit

    try:
        count = clear_session_threads(str(session_id))
        result = "SUCCESS" if count else "EMPTY"  # EMPTY = 정리할 대화가 애초에 없었음
        stage, error_code, detail = "SAVE", None, f"threads_cleared={count}"
    except Exception as e:
        result, stage, error_code, detail = "FAILURE", "ERROR", type(e).__name__, None
        logger.warning("[ai_cleanup] thread_cleanup_failed session=%s", str(session_id)[:8], exc_info=True)

    try:
        write_audit(db, stage=stage, actor_type="SYSTEM", result=result,
                    session_id=session_id, member_id=member_id,
                    target_type="ai_conversation", target_id=str(session_id),
                    error_code=error_code, detail=detail)
        await db.commit()
    except Exception:
        logger.warning("[ai_cleanup] audit_write_failed session=%s", str(session_id)[:8], exc_info=True)
