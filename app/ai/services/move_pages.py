from app.ai.state import AppState

# # 쪽 넘기기 (다음·이전 페이지) # # [AI 추가] 261110

# 쪽 넘기기 목록 화면 (공지): 지자체(C-06)·마을이장(C-07) 공지, 복지 목록(W-01), 복지 상세 화면(W-02)
# 쪽 넘기기 목록 화면 (장터): D-01(장터구매 화면)·D-06(공동구매 신청내역),
# 쪽 넘기기 목록 화면 (품앗이): E-01(품앗이 달력)·E-02d(품앗이 모집 날짜 선택)·E-06(품앗이 지원), E-10(품앗이 내역)

# 장터·품앗이 목록은 FE 가 page_count 를 보내면 그대로 따라간다
# [AI 추가] 261112 D-01 은 PAGED_LIST_SCREENS 에 넣지 않는다: 분류 고르기 단계에는 쪽이 없으므로, 상품 목록을 보일 때만 FE 가 page_count 를 보내는 것으로 판단한다
#   ("더 많은 물건 없어?" -> 상품 목록이면 next_page, 분류 고르기 단계면 market)
PAGED_LIST_SCREENS = {"C-06", "C-07", "C-08", "W-01", "W-03"}  # 화면에서 page_count를 보내지 않을 때 쓰는 예비 목록 [AI 수정] 261116 W-03 복지 검색 결과 [AI 수정] 261118 C-08 검색 결과
PAGE_EDGE_MESSAGES = {  # 더 넘길 쪽이 없을 때 (이때는 화면에 명령을 보내지 않는다)
    "next_page": "마지막 쪽이에요.",
    "prev_page": "첫 쪽이에요.",
}
NO_PAGES_MESSAGE = "이 화면은 넘길 쪽이 없어요."  # 쪽이 없는 화면, 또는 쪽이 1개뿐인 목록 (FE 261111 회신)
PAGE_EDGE_COMMAND = "PAGE_EDGE"  # 넘길 수 없을 때 보내는 명령. 화면은 그대로 두고 안내만 한다(ACTION_SCREEN_MAP 에 없어서 응답 screen 은 null). None 으로 두면 ai.py 가 kiosk_command 대신 지난 턴의 action(예: SHOW_NOTICE_ANSWER)을 내보내 화면이 옛 공지로 옮겨질 수 있다.


def is_paged_screen(state: AppState) -> bool:  # 지금 화면이 페이지가 있는 화면인지 [AI 추가] 261110
    # FE 가 쪽 정보(page_count)를 보냈으면 그 화면은 쪽이 있는 목록이다 (장터·품앗이도 이걸로 따라간다)
    # 아직 안 보내는 화면은 알려진 목록 화면(PAGED_LIST_SCREENS)으로 판단한다
    screen = state.get("screen_context") or {}
    return screen.get("page_count") is not None or screen.get("screen") in PAGED_LIST_SCREENS

def page_edge(state: AppState, route: str) -> str | None:  # 양끝 페이지여서 더 넘길 페이지가 없을 때에 대한 안내 문장, 넘길 수 있거나 모르면 None [AI 추가] 261110
    screen = state.get("screen_context") or {}
    page, cnt = screen.get("page"), screen.get("page_count")  # page 는 0부터
    if page is None or cnt is None:  # FE 가 쪽 정보를 안 보냈으면 판단하지 않고 명령을 보낸다 (FE 가 끝 쪽이면 무시)
        return None
    if cnt <= 1:  # [AI 추가] 261124 쪽이 1개뿐이면 「다음」·「이전」 모두 「마지막 쪽」·「첫 쪽」이 아니라 넘길 쪽이 없다고 말한다
        return NO_PAGES_MESSAGE
    if route == "next_page" and page >= cnt - 1:
        return PAGE_EDGE_MESSAGES["next_page"]
    if route == "prev_page" and page <= 0:
        return PAGE_EDGE_MESSAGES["prev_page"]
    return None
