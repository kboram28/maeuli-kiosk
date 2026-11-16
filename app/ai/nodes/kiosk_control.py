from app.ai.state import AppState
from app.ai.services.move_pages import is_paged_screen, page_edge, NO_PAGES_MESSAGE, PAGE_EDGE_COMMAND  # [백엔드 수정] 261111 오타 fro, → from (이대로면 서버 시작 시 SyntaxError)
from app.ai.services.notice_service import news_page_turn_speech  # [AI 추가] 261116 통합 검색 결과 쪽 넘기기 읽기


# # 키오스크 조작 (소리 크기) # # [AI 수정] 261028
# 회원 여부와 상관없이 쓴다. 하던 기능의 단계(action)는 건드리지 않고, 이번 턴에만 프론트에 보낼 명령을 kiosk_command 에 담는다.
# action 을 덮어쓰면 "모집할까요?" 같은 확인 질문을 기다리던 중 소리를 바꾼 뒤 "응"이라고 해도 확인 단계로 돌아가지 못한다.
KIOSK_COMMANDS = {
    "volume_up": ("VOLUME_UP", "소리를 키웠어요."),
    "volume_down": ("VOLUME_DOWN", "소리를 줄였어요."),
    "go_back": ("GO_BACK", "이전 화면으로 갈게요."),
    "go_home": ("GO_HOME", "처음 화면으로 갈게요."),
    "next_page": ("NEXT_PAGE", "다음 장으로 갈게요."),
    "prev_page": ("PREV_PAGE", "이전 페이지로 갈게요."),
}

def kiosk_control_node(state: AppState):
    route = state.get("kiosk_route")

    # [AI 추가] 261110 페이지를 넘길 수 없으면 화면 명령 없이 안내만 한다
    if route in ("next_page", "prev_page"):
        if not is_paged_screen(state):
            return {"response": NO_PAGES_MESSAGE, "kiosk_command": PAGE_EDGE_COMMAND}
        if edge := page_edge(state, route):
            return {"response": edge, "kiosk_command": PAGE_EDGE_COMMAND}

        # [AI 추가] 261116 FE-F09 요청 3 — 통합 검색 결과(C-08)면 넘긴 쪽 항목을 화면과 같은 번호로 읽는다 (2쪽 -> 4~6번)
        if page_speech := news_page_turn_speech(state, route):
            command, lead = KIOSK_COMMANDS[route]
            speech = [lead, *page_speech]
            return {"response": "\n".join(speech), "speech": speech, "kiosk_command": command}

    command, response = KIOSK_COMMANDS.get(route, (None, "다시 한 번 말씀해 주세요."))
    return {
        "response": response,
        "kiosk_command": command,
    }
