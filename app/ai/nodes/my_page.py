from langchain_typesafe import Choice, TypeSafeClassifier
from app.ai.state import AppState


# # 내 정보 (A-09) # # [AI 추가] 261115
# 내 정보 화면(frontend MyInfoScreen.jsx)을 말로 연다: 첫 화면(OPEN_MY_INFO) · 내 신청 내역 칸 · 저장한 소식 칸.
# 로그인(login.py)처럼 화면을 여는 action 만 보낸다. 목록은 화면이 스스로 불러온다.
# 「내 신청 내역」은 메인·전체 탭에서 말했을 때만 여기로 온다 (FE 회신 261114 · 팀 결정 261115).
#   품앗이 화면(E-)·장터 화면(D-)에서 말한 「신청 내역」은 supervisor 가 pumasi(E-10)·market(D-06)으로 보낸다.
my_page_classifier = TypeSafeClassifier()

MY_PAGE_CHOICE = Choice(
    instructions="농촌 고령자용 키오스크의 '내 정보' 기능에서 사용자가 무엇을 보려는지 하나만 고른다.",
    criteria={
        # [AI 수정] 261115 「내 정보 수정」 칸이 아니라 내 정보 첫 화면(세 칸)을 연다.
        # 고치려는 말(「내 정보 수정할래」 「전화번호가 바뀌었어」)은 supervisor 가 member_request(정보 수정 요청 대화)로 보낸다.
        "my_info": (
            "내 정보 화면(첫 화면)을 열어 보려는 말. "
            "예: 내 정보 보여줘, 내 정보 볼래, 내 정보 화면 열어줘, 내 정보 들어갈래."
        ),
        "my_application": (
            "내가 신청한 것들의 내역을 보려는 말. "
            "예: 내 신청 내역 보여줘, 신청 내역 볼래, 내가 신청한 거 전부 보여줘, 내가 뭐 신청했지?"
        ),
        "saved_news": (
            "저장해 둔 소식(북마크)을 다시 보려는 말. "
            "예: 저장한 소식 보여줘, 저장해 둔 거 볼래, 내가 저장한 복지 소식 다시 볼래."
        ),
    },
)

MY_PAGE_SCREENS = {  # action, 안내 문장
    "my_info": ("OPEN_MY_INFO", "내 정보 화면을 열어 드릴게요."),
    "my_application": ("OPEN_MY_APPLICATIONS", "내 신청 내역을 보여 드릴게요."),
    "saved_news": ("OPEN_SAVED_NEWS", "저장한 소식을 보여 드릴게요."),
}

def classify_my_page(text: str) -> str:
    decision = my_page_classifier.invoke({"state": {"user_message": text}, "questions": {"my_page": MY_PAGE_CHOICE}})
    answer = decision.choices["my_page"]
    print(
        "[내 정보 분류] (jev)",
        {"choice": answer.choice, "confidence": answer.confidence, "probabilities": answer.probabilities},
    )
    return answer.choice

def my_page_node(state: AppState):  # 내 정보 노드
    text = state.get("user_message", "").strip()
    intent = classify_my_page(text)

    if not state.get("member_id"):  # 내 정보는 회원 전용 (본인 확인 창을 띄운다)
        return {
            "response": "내 정보는 본인 확인을 하신 뒤에 볼 수 있어요. 본인 확인 화면을 띄워 드릴게요.",
            "action": "OPEN_IDENTITY",
            "active_flow": None,
        }

    action, response = MY_PAGE_SCREENS[intent]
    return {
        "response": response,
        "action": action,
        "active_flow": None,  # 화면만 여는 기능이라 이어지는 대화 단계가 없다
    }
