from app.ai.state import AppState

# 회원가입 요청
def signup_node(state: AppState):
    # 이미 가입을 마친 회원이면 창을 띄우지 않는다
    if state.get("member_id"):
        return {
            "response": "이미 가입이 되어 있어요. 원하시는 기능을 말씀해 주세요.",
            "action": "IDENTITY_ALREADY_VERIFIED",
        }

    return {
        "response": "회원가입을 진행할게요.",
        "action": "OPEN_SIGNUP",
    }