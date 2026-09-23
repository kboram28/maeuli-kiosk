from app.ai.state import AppState
from pydantic import BaseModel, Field
from typing import Literal

from app.ai.llm import model

# # 입력 방식 인식: 음성/텍스트, 터치 # #
def route_input_mode(state: AppState):
    if state.get("input_mode") == "TOUCH":
        return "touch"
    return "ai"

def touch_router(state: AppState):
    action = state.get("touch_action")

    if action == "OPEN_NOTICE_LIST":
        return {"selected_agent": "village_info"}

    if action == "SELECT_PUMASI":
        return {"selected_agent": "pumasi"}

    if action == "SELECT_MARKET_PRODUCT":
        return {"selected_agent": "market"}

    return {"selected_agent": "other"}

def route_after_touch(state: AppState):
    return state.get("selected_agent", "other")

# # 에이전트 감독관 # #
class SupervisorDecision(BaseModel):
    route: Literal["village_info", "market", "pumasi", "other", "exit"] = Field(
        description="사용자 요청을 처리할 담당 영역"
    )

supervisor_model = model.with_structured_output(SupervisorDecision)

SUPERVISOR_SYSTEM = '''
너는 농촌 고령자용 AI 키오스크의 감독관 에이전트다.

현재 테스트에서 활성화된 전문 에이전트는 village_info 하나다.

라우팅 규칙:
- 마을 소식, 공지, 복지, 행사, 건강검진, 지원금, 공동수거 등 마을정보 관련 요청 -> village_info
- 이동장터, 장보기, 물건 주문, 장터 방문 일정 등 장터 관련 요청 -> market
- 품앗이, 일손 돕기, 도움 요청, 품앗이 참여, 품앗이 목록 조회 등 품앗이 관련 요청 -> pumasi
- 대화를 끝내려는 요청 -> exit
- 그 밖의 요청 -> other

종료 표현은 정확히 같은 문장일 필요가 없다.
예: 그만하자, 끝, 됐어, 수고혀, 이제 갈란다, 이제 가볼게 등.
'''

def supervisor_node(state: AppState):
    text = state.get("user_message", "").strip()

    current_notice_id = state.get("current_notice_id")
    active_flow = state.get("active_flow")

    # 1. 우선 현재 발화의 의도를 판단
    decision = supervisor_model.invoke([
        {"role": "system", "content": SUPERVISOR_SYSTEM},
        {
            "role": "user",
            "content": f"""
현재 보고 있는 마을 공지: {current_notice_id or "없음"}
현재 진행 중인 기능: {active_flow or "없음"}
사용자 발화: {text}

사용자가 마을정보, 장터, 품앗이 등 다른 기능을 명확하게 요청하면
현재 진행 중인 기능과 관계없이 해당 기능으로 분류하라.

반대로 '2개', '첫 번째 거', '언제까지?', '그걸로 해줘'처럼
현재 문맥 없이는 의미가 불완전한 후속 발화는 other로 분류해도 된다.
"""
        },
    ])

    # 2. 종료는 최우선
    if decision.route == "exit":
        return {
            "selected_agent": "exit",
            "should_end": True,
            "active_flow": None,
        }

    # 3. 명확하게 다른 기능을 요청했다면 그쪽으로 전환
    if decision.route in ["village_info", "market", "pumasi"]:
        return {
            "selected_agent": decision.route,
            "should_end": False,
            "active_flow": decision.route,
        }

    # 4. 현재 발화가 other라면 기존 대화 문맥 유지
    if decision.route == "other" and active_flow:
        return {
            "selected_agent": active_flow,
            "should_end": False,
        }

    # 5. 진행 중인 기능도 없으면 일반 대화
    return {
        "selected_agent": "other",
        "should_end": False,
    }

def route_after_supervisor(state: AppState):
    return state.get("selected_agent", "other")


# # 대화 세선 종료 # #
def end_session_node(state: AppState):
    return {
        "response": "네, 알겠어요. 다음에 또 말씀해 주세요.",
        "action": "END_SESSION",

        "active_flow": None,

        # 장터
        "market_intent": None,
        "market_visit_list": [],
        "market_order_phase": None,
        "market_order_state": {},
        "market_missing_fields": [],
        "market_confirm": None,

        # 품앗이
        "pumasi_intent": None,
        "pumasi_help_request_list": [],
        "selected_pumasi": None,
        "pumasi_apply_confirm": None,
        "conflicting_pumasi": None,
        "pumasi_apply_confirm_conflict": None,
        "pumasi_apply_phase": None,
        "pumasi_request_state": None,
        "pumasi_missing_fields": [],
        "pumasi_confirm": None,

        # 마을 공지
        "village_intent": None,
        "notice_list": [],
        "current_notice_id": None,
        "question": None,
        "notice_context": {},
    }