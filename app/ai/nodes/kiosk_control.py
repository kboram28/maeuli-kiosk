from app.ai.state import AppState


# # 키오스크 조작 (소리 크기) # # [AI 수정] 261028
# 회원 여부와 상관없이 쓴다. 하던 기능의 단계(action)는 건드리지 않고, 이번 턴에만 프론트에 보낼 명령을 kiosk_command 에 담는다.
# action 을 덮어쓰면 "모집할까요?" 같은 확인 질문을 기다리던 중 소리를 바꾼 뒤 "응"이라고 해도 확인 단계로 돌아가지 못한다.
KIOSK_COMMANDS = {
    "volume_up": ("VOLUME_UP", "소리를 키웠어요."), 
    "volume_down": ("VOLUME_DOWN", "소리를 줄였어요."), 
    "go_back": ("GO_BACK", "이전 화면으로 갈게요."), 
    "go_home": ("GO_HOME", "처음 화면으로 갈게요."), 
}


def kiosk_control_node(state: AppState):
    command, response = KIOSK_COMMANDS.get(state.get("kiosk_route"), (None, "다시 한 번 말씀해 주세요."))
    return {
        "response": response,
        "kiosk_command": command,
    }
