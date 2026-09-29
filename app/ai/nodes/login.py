from app.ai.state import AppState


# 로그인(본인 확인) 요청: 화면에 본인 확인 창을 띄우라는 명령만 보낸다.
# 생년월일·비밀번호는 화면에서 입력받아 프론트가 본인 확인 API(ACC-03)를 직접 호출한다.
# (비밀번호가 대화 기록이나 LLM 에 들어가지 않도록 모델은 값을 받지도, 보내지도 않는다)
def login_node(state: AppState):
    # 이미 본인 확인을 마친 회원이면 창을 띄우지 않는다
    if state.get("member_id"):
        return {
            "response": "이미 본인 확인이 되어 있어요. 원하시는 기능을 말씀해 주세요.",
            "action": "IDENTITY_ALREADY_VERIFIED",
        }

    return {
        "response": "본인 확인 화면을 띄워 드릴게요. 화면에서 생년월일과 비밀번호를 눌러 주세요.",
        "action": "OPEN_IDENTITY",
    }
