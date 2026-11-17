from langchain_typesafe import Choice, TypeSafeClassifier

from app.ai.state import AppState


# # 얼굴 등록 제안 (A-04F) # # [AI 추가] 261117 Front 11/17 「AI 확인 부탁 ②」 · 음성 구간 ③
# 번호로 로그인했고 얼굴을 아직 등록하지 않은 사람에게 A-04 화면이 「다음부터 얼굴로 확인할까요?」를 묻는다.
# 제안 카드가 떠 있는 동안 Front 는 screen="A-04F" 로 보낸다 (선 멘트 중에는 "A-04").
#   FACE_ENROLL_YES     -> 동의 화면(A-07). 읽을 문장 없음 (A-07 이 바로 동의 안내를 읽는다)
#   FACE_ENROLL_NO      -> 등록 안 함 -> Front 가 선 멘트로. 읽을 문장 없음 (선 멘트를 바로 읽는다)
#   FACE_ENROLL_UNCLEAR -> 다시 묻는다. 일상 대화도 여기로 (평소 일상 대화 action 은 C-01 로 이동하므로 공지 목록으로 넘어가지 않게)
# 「공지 보여줘」처럼 다른 기능을 말하면 supervisor 가 평소처럼 그 기능으로 보낸다 (Front 가 등록 안 함으로 처리).
# Jev로 판단한다.
FACE_OFFER_SCREEN = "A-04F"
FACE_ENROLL_ACTIONS = ("FACE_ENROLL_YES", "FACE_ENROLL_NO", "FACE_ENROLL_UNCLEAR")
FACE_ENROLL_REASK = "얼굴로 확인할까요? 네, 또는 다음에라고 말씀해 주세요."
FACE_ENROLL_UNCLEAR_LIMIT = 2  # 알 수 없는 대답이 이 횟수째면 등록 안 함(FACE_ENROLL_NO). 카드 위에서는 소리 조절 등이 끼어도 이어서 센다

# supervisor 분류기에 알리는 「답을 기다리는 중」 설명 (WAITING_ACTIONS 와 같은 역할).
# 「아니 됐어」「그만」이 종료(exit_check)·처음으로(go_home)로 빠지지 않게 한다
FACE_OFFER_WAITING = (
    "얼굴 등록 제안: '다음부터 얼굴로 확인할까요?'에 대한 답을 기다리는 중 "
    "(\"네\", \"응\"은 등록하겠다는 답, \"됐어\", \"아니\", \"그만\", \"다음에\"는 등록하지 않겠다는 답)"
)


def is_face_offer_screen(state: AppState) -> bool:
    return (state.get("screen_context") or {}).get("screen") == FACE_OFFER_SCREEN


face_enroll_classifier = TypeSafeClassifier()

FACE_ENROLL_CHOICE = Choice(
    instructions=(
        "키오스크가 '다음부터 얼굴로 확인할까요? 카메라만 보면 바로 확인할 수 있어요.'라고 물었다. "
        "농촌 고령자 사용자의 대답이 얼굴 등록에 대한 승낙인지 거절인지 하나만 고른다."
    ),
    criteria={
        "yes": (
            "얼굴로 확인하는 것(얼굴 등록)에 동의하는 대답. "
            "예: 네, 응, 그래, 응 해줘, 등록할게, 그래 한번 해 보지, 얼굴로 할래, 그렇게 해 줘."
        ),
        "no": (
            "얼굴 등록을 하지 않겠다거나 미루는 대답. "
            "예: 다음에, 아니, 아니 됐어, 괜찮아요, 안 할래, 그만, 번호로 할게, 그냥 번호로 하는 게 편해, 지금은 말고."
        ),
        "unclear": (
            "승낙인지 거절인지 알 수 없는 말. 다시 말해 달라는 말, 질문, 얼굴 등록과 상관없는 일상 대화도 여기. "
            "예: 뭐라고?, 그게 뭔데?, 사진 찍는 거야?, 잘 모르겠어, 오늘 날씨 좋네, 배고프다."
        ),
    },
)


def classify_face_answer(text: str) -> str:
    decision = face_enroll_classifier.invoke(
        {"state": {"user_message": text}, "questions": {"face_enroll": FACE_ENROLL_CHOICE}}
    )
    answer = decision.choices["face_enroll"]
    print(
        "[얼굴 등록 제안 (jev)]",
        {"choice": answer.choice, "confidence": answer.confidence, "probabilities": answer.probabilities},
    )
    return answer.choice


def face_enroll_node(state: AppState):
    choice = classify_face_answer(state.get("user_message", "").strip())
    if choice == "yes":
        return {"action": "FACE_ENROLL_YES", "response": "", "face_enroll_unclear_count": 0}
    if choice == "no":
        return {"action": "FACE_ENROLL_NO", "response": "", "face_enroll_unclear_count": 0}

    # [AI 추가] 261117 Front 추가 질문 회신: 알 수 없는 대답이 두 번째면 다시 묻지 않고 등록 안 함 (기본값이 등록 안 함)
    unclear_count = (state.get("face_enroll_unclear_count") or 0) + 1
    if unclear_count >= FACE_ENROLL_UNCLEAR_LIMIT:
        print("[얼굴 등록 제안] 알 수 없는 대답", unclear_count, "번째 -> 등록 안 함")
        return {"action": "FACE_ENROLL_NO", "response": "", "face_enroll_unclear_count": 0}
    
    return {"action": "FACE_ENROLL_UNCLEAR", "response": FACE_ENROLL_REASK, "face_enroll_unclear_count": unclear_count}
