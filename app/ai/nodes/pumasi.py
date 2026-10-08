import re  # [AI 추가] 261008
from typing import Literal, Optional
from pydantic import BaseModel
from datetime import datetime  # [AI 추가] 260928
import requests
from langchain_core.messages import SystemMessage, HumanMessage
from langchain_typesafe import Choice, TypeSafeClassifier  # [AI 추가] 261008

from app.ai.state import AppState
from app.core.config import settings
from app.core.time import KST, now_kst
from app.ai.llm import model
# [백엔드 수정] 백엔드 오류(회원 전용 등)를 사용자 문장으로 안내하고, 단말 키(X-Kiosk-Key)를 함께 보내기 위한 도구
from app.ai.services.backend_client import BackendUserError, auth_headers, check_response
from app.ai.services.list_filter import (  # 목록 검색 공통 도구 [AI 추가] 260929
    compact, describe_date_range, in_date_range, normalize_date_range, today_line,
)
from app.ai.services.pumasi_service import (
    fetch_my_pumasi_application_items,
    fetch_pumasi_list,
    fetch_my_confirmed_pumasi_schedule,
    create_pumasi_request,
    change_pumasi_application,  # 260924 추가
    cancel_existing_pumasi_application,  # 품앗이 지원 취소 (260928)
)
from app.ai.mocks.mock_data import (
    MOCK_PUMASI_HELP_REQUEST_LIST,
    MOCK_PUMASI_HELP_APPLICATION,
)


# # 품앗이 닫힌 선택지 분류 (Jev) # # [AI 추가] 261008
# 정해진 선택지 중 하나를 고르는 판단은 GPT structured output 대신 TypeSafeClassifier 로 한다 (supervisor 와 같은 방식).
# 날짜·장소·인원 같은 값을 뽑는 일(모집 정보, 목록 검색 조건)만 GPT 로 한다.
pumasi_classifier = TypeSafeClassifier()

def classify_pumasi_choice(tag: str, choice: Choice, state: dict) -> str:
    decision = pumasi_classifier.invoke({"state": state, "questions": {tag: choice}})
    answer = decision.choices[tag]

    print(
        f"[JEV pumasi] {tag}",
        {
            "choice": answer.choice,
            "confidence": answer.confidence,
            "probabilities": answer.probabilities,
        }
    )

    return answer.choice

# [AI 수정] 261008 GPT PumasiDecision -> Jev
PUMASI_ROUTE_CHOICE = Choice(
    instructions=(
        "농촌 고령자용 키오스크의 품앗이 기능에서 사용자 발화를 어느 세부 기능으로 보낼지 하나만 고른다. "
        "'모집', '사람 구해줘', '도와줄 사람 필요해'는 새 모집 등록이고, "
        "'지원할래', '내가 할게', '참여할래'는 남의 품앗이에 참여하는 것이다."
    ),
    criteria={
        "PUMASI_REQUEST": (
            "본인이 도움을 받기 위해 새 품앗이 모집을 등록하려는 경우. "
            "예: 품앗이 사람 좀 모집해줘, 고추 따는 사람 구해줘, 내일 밭일 좀 도와달라고 올려줘, "
            "내일 일손 좀 구해야겠어, 품앗이 요청 하나 등록할래, 마을회관 청소 도와줄 사람 모집해줘."
        ),
        "PUMASI_APPLY": (
            "이미 등록된 다른 사람의 품앗이에 본인이 참여·지원하려는 경우. "
            "예: 품앗이 지원할래, 품앗이 지원하고 싶어, 고추 따는 거 내가 할게, 저 일 내가 도와줄게, "
            "감자 캐는 데 참여할래, 마을회관에서 하는 품앗이에 지원하고 싶어."
        ),
        "PUMASI_LIST": (
            "등록된 품앗이 모집 목록을 보거나, 본인이 지원한 품앗이 내역을 보려는 경우. "
            "장소·할 일·날짜·기간·시간대 조건으로 목록을 추려 보는 것도 포함한다. "
            "예: 품앗이 뭐 있나?, 도움 필요한 일 있나?, 내가 지원한 내역 보여줘, "
            "장소가 마을회관인 것만 보여줘, 이번 주 오후에 하는 거 있나?"
        ),
        "PUMASI_CANCEL": (
            "본인이 이미 지원한 품앗이를 취소하려는 경우. "
            "예: 품앗이 지원한 거 취소할래, 내일 밭일하겠다고 한 거 그냥 안 할래, "
            "몸이 안 좋아서 오늘은 쉴래, 취소할 수 있는 품앗이 지원 보여줘."
        ),
    },
)

# 아래 GPT 분류 정의는 모델 비교 스크립트(scripts/bench_llm_models.py)에서 쓰므로 남겨 둔다 (노드에서는 위 Jev 를 쓴다)
class PumasiDecision(BaseModel):
    intent: Literal["PUMASI_REQUEST", "PUMASI_APPLY", "PUMASI_LIST", "PUMASI_CANCEL"]  # [AI 수정] 260928

# [AI 수정] 260928
PUMASI_SYSTEM = """
너는 품앗이 요청을 분류하는 에이전트다.

사용자의 요청을 다음 중 하나로 분류하라.

- PUMASI_REQUEST:
  사용자가 다른 사람의 도움이 필요하여
  새로운 품앗이 모집 요청을 등록하려는 경우.
  본인이 도움을 받기 위해 사람을 모집하거나,
  일을 도와줄 사람을 구하려는 표현이 여기에 해당한다.

- PUMASI_APPLY:
  이미 등록된 다른 사람의 품앗이에
  본인이 참여하거나 지원하려는 경우.

- PUMASI_LIST:
  - 현재 등록된 품앗이 모집 목록을 조회하거나,
  - 사용자가 본인이 지원한 품앗이 내역을 확인하려는 경우.

- PUMASI_CANCEL:
  - 사용자가 지원한 품앗이 목록 중에서 취소하고 싶은 것이 있을 경우.

중요:
- "모집", "사람 구해줘", "도와줄 사람 필요해", "올려줘", "요청 등록" 등은
  새로운 품앗이 요청을 만드는 것이므로 PUMASI_REQUEST다.
- "지원할래", "내가 할게", "참여할래" 등은
  다른 사람의 품앗이에 참여하는 것이므로 PUMASI_APPLY다.
- "취소할래", "안할래" 등은 지원했던 품앗이를 취소하는 것이므로 PUMASI_CANCEL이다.

예시:

[PUMASI_LIST]
- "품앗이 뭐 있나?" -> PUMASI_LIST
- "품앗이 오늘 뭐 있는지 좀 보자" -> PUMASI_LIST
- "도움 필요한 일 있나?" -> PUMASI_LIST
- "품앗이 지원 내역 보여줘" -> PUMASI_LIST
- "내가 지원한 내역 보여줘" -> PUMASI_LIST
- "내 품앗이 참여 내역 좀 보자" -> PUMASI_LIST
- "장소가 마을회관인 것만 보여줘" -> PUMASI_LIST
- "25일부터 30일까지 있는 품앗이 보여줘" -> PUMASI_LIST
- "이번 주 오후에 하는 거 있나?" -> PUMASI_LIST

[PUMASI_APPLY]
- "고추 따는 거 내가 할게" -> PUMASI_APPLY
- "품앗이 지원할래" -> PUMASI_APPLY
- "저 일 내가 도와줄게" -> PUMASI_APPLY
- "감자 캐는 데 참여할래" -> PUMASI_APPLY

[PUMASI_REQUEST]
- "내일 밭일 좀 도와달라고 올려줘" -> PUMASI_REQUEST
- "품앗이 사람 좀 모집해줘" -> PUMASI_REQUEST
- "고추 따는 사람 구해줘" -> PUMASI_REQUEST
- "내일 일손 좀 구해야겠어" -> PUMASI_REQUEST
- "품앗이 요청 하나 등록할래" -> PUMASI_REQUEST
- "마을회관 청소 도와줄 사람 모집해줘" -> PUMASI_REQUEST

[PUMASI_CANCEL]
- "내일 밭일하겠다고 한거 그냥 안할래" -> PUMASI_CANCEL
- "품앗이 지원한거 취소할레" -> PUMASI_CANCEL
- "지금 몸상태가 안좋아서 오늘은 쉴래" -> PUMASI_CANCEL
"""

# 내 지원 내역 조회 요청 키워드 (이 경우 전체 품앗이 목록 없이 내 지원 내역만 보여준다)
# [백엔드 수정] 260930 — "신청"도 "지원"과 같은 뜻으로 자주 쓰는데(예: "내가 신청한 목록") 이 목록에
# 없어서 전체 품앗이 목록까지 같이 보여주는 문제가 있었음 -> "신청" 계열 표현 추가
MY_APPLICATION_KEYWORDS = [
    "지원 내역",
    "지원내역",
    "지원한 내역",
    "내가 지원한",
    "내 지원",
    "참여 내역",
    "참여내역",
    "신청 내역",
    "신청내역",
    "신청한 내역",
    "내가 신청한",
    "내 신청",
    "신청한 목록",
]

# 지원 취소 의사 키워드 ("내가 지원한 거 취소할래" 가 지원 내역 조회로 가지 않도록)
CANCEL_KEYWORDS = ["취소", "안 할래", "안할래", "빠질래"]

def is_my_application_request(text: str) -> bool:
    return any(keyword in text for keyword in MY_APPLICATION_KEYWORDS)


# ── 품앗이 fast path [AI 추가] 261008 ──────────────────────────
# 뜻이 분명한 짧은 말은 GPT 없이 규칙으로 처리한다 (공지 fast path 와 같은 방식).
# 아는 말(품앗이·보여줘·지원할래·첫 번째·거…)을 모두 지웠을 때 남는 말이 없을 때만 규칙으로 처리하고,
# 모르는 말이 남으면 조건·대상일 수 있으므로 기존 GPT 판단으로 넘긴다.
def fast_text(text: str) -> str:  # 공백·문장부호를 뺀 발화 ("첫 번째 거 할게!" -> "첫번째거할게")
    return re.sub(r"[^0-9A-Za-z가-힣]", "", text or "")

def _fast_words(*words: str) -> re.Pattern:  # 긴 말부터 지우고, 말 뒤에 붙은 조사도 함께 지운다
    alternation = "|".join(sorted(map(re.escape, set(words)), key=len, reverse=True))
    return re.compile(f"(?:{alternation})(?:은|는|이|가|을|를|도|만|좀|들|에|로|으로)?")

def normalize_ordinal_text(text: str) -> str:
    """
    번호/서수 선택 발화의 STT 오인식·오타를 보정한다.
    예:
    - 첫 번쨰거 -> 첫번째거
    - 첫번재거 -> 첫번째거
    - 두번재 -> 두번째
    """
    t = fast_text(text)

    replacements = {
        "쨰": "째",
        "번재": "번째",
        "번쨰": "번째",
    }
    
    for wrong, correct in replacements.items():
        t = t.replace(wrong, correct)

    return t

# 목록·지원·취소 요청에 공통으로 붙는, 조건이 아닌 말
PUMASI_FAST_COMMON_WORDS = (
    "품앗이", "일손", "일거리", "할일", "필요한일", "도울일", "도와줄일", "도움", "목록", "리스트", "내역",
    "좀", "거", "것", "꺼", "걸", "그", "요", "지금", "현재", "전체", "전부", "모든", "무슨", "어떤", "뭐", "뭔", "뭐가",
    "있어요", "있어", "있나요", "있나", "있니", "있는지", "있는", "있으면",
    "보여주세요", "보여줘요", "보여줘", "보여줄래", "볼래", "보자", "봐", "알려주세요", "알려줘요", "알려줘", "줘", "주세요",
    "할수있는", "하는", "나도", "저도", "내가", "제가", "내", "제", "하나",
)
# 목록·내 지원 내역 보기 ("품앗이 뭐 있어?", "내가 지원한 내역 보여줘")
PUMASI_FAST_LIST_RE = _fast_words(
    *PUMASI_FAST_COMMON_WORDS,
    "지원한", "신청한", "참여한", "지원", "신청", "참여", "필요한", "도와줄", "도울",
)
# 일반 지원 의사 ("품앗이 지원하고 싶어", "일손 좀 돕고 싶어", "나도 품앗이 참여할래")
PUMASI_FAST_APPLY_WORDS = (
    "지원하고싶어요", "지원하고싶어", "지원하고싶다", "지원하고싶은데", "지원할래요", "지원할래", "지원할게요", "지원할게",
    "지원해볼래", "지원하려고", "지원하기", "지원",
    "참여하고싶어요", "참여하고싶어", "참여하고싶다", "참여할래요", "참여할래", "참여할게요", "참여할게", "참여",
    "신청하고싶어", "신청할래", "신청할게", "신청",
    "돕고싶어요", "돕고싶어", "돕고싶다", "돕고싶은데", "도와줄래", "도와줄게", "도와주고싶어", "도와드릴게", "돕기",
    "하고싶어요", "하고싶어", "하고싶다", "하고싶은데", "할래요", "할래", "할게요", "할게", "해볼래",
)
PUMASI_FAST_APPLY_RE = _fast_words(*PUMASI_FAST_COMMON_WORDS, *PUMASI_FAST_APPLY_WORDS)
# 일반 지원 취소 의사 ("품앗이 지원한 거 취소할래", "취소할 수 있는 품앗이 지원 있으면 보여줘")
PUMASI_FAST_CANCEL_WORDS = (
    "지원한", "신청한", "참여한", "지원", "신청", "참여", "하겠다고한", "한다고한",
    "취소하고싶어", "취소할래요", "취소할래", "취소할게요", "취소할게", "취소해줘", "취소해주세요", "취소해", "취소할수있는",
    "취소하려고", "취소", "빼줘", "뺄래", "빠질래", "안할래", "안할게",
)
PUMASI_FAST_CANCEL_RE = _fast_words(*PUMASI_FAST_COMMON_WORDS, *PUMASI_FAST_CANCEL_WORDS)

# 목록에서 번호로 고르기 ("1번", "첫 번째 거 할게", "두 번째 걸로", "마지막 거")
PUMASI_ORDINAL_WORDS = {
    "첫번째": 1, "첫째": 1, "첫번": 1, "두번째": 2, "둘째": 2, "세번째": 3, "셋째": 3, "네번째": 4, "넷째": 4,
    # 음성 인식이 숫자를 한글로 적는 경우 ("일 번"). "이번"은 '이번 주'와 헷갈려서 넣지 않는다 [AI 추가] 261008
    "일번": 1, "삼번": 3, "사번": 4, "오번": 5,
    "다섯번째": 5, "다섯째": 5, "여섯번째": 6, "일곱번째": 7, "여덟번째": 8, "아홉번째": 9, "열번째": 10,
    "마지막": -1, "맨끝": -1, "맨마지막": -1,
}
PUMASI_ORDINAL_RE = re.compile(
    r"(\d{1,2})번째|(\d{1,2})번|" + "|".join(sorted(PUMASI_ORDINAL_WORDS, key=len, reverse=True))
)
PUMASI_SELECT_COMMON_WORDS = (
    "거", "것", "꺼", "걸", "그", "이거", "그거", "요", "품앗이", "선택", "선택할게", "골라", "고를게",
    "해줘", "해주세요", "해", "줘", "주세요", "응", "네", "그래", "좋아",
    # 번호 바로 뒤에 붙는 말과 말버릇 ("1번이요", "첫 번째로", "저는 첫 번째 거요", "그럼 2번") [AI 추가] 261008
    "이요", "이에요", "예요", "에요", "이야", "야", "로", "으로", "저는", "저", "나는", "난", "그럼", "그러면",
    "그냥", "음", "어", "예", "할게요", "할게", "할래요", "할래", "해볼게", "해볼래", "하고싶어요", "하고싶어",
)
PUMASI_FAST_APPLY_SELECT_RE = _fast_words(
    *PUMASI_SELECT_COMMON_WORDS,
    "할게요", "할게", "할께", "할래요", "할래", "하겠습니다", "하겠어", "할거야", "하자",
    "지원", "지원할게", "지원할래", "지원해줘", "참여", "참여할게", "참여할래", "신청", "신청할게",
    "지원하고싶어요", "지원하고싶어", "참여하고싶어", "신청하고싶어",
)
PUMASI_FAST_CANCEL_SELECT_RE = _fast_words(*PUMASI_SELECT_COMMON_WORDS, *PUMASI_FAST_CANCEL_WORDS)

def parse_fast_order(text: str, filler_re: re.Pattern) -> Optional[int]:
    """발화가 번호 하나 + 아는 말로만 되어 있으면 그 번호(1부터, 마지막은 -1). 아니면 None."""
    t = normalize_ordinal_text(text)
    matches = list(PUMASI_ORDINAL_RE.finditer(t))
    if len(matches) != 1:
        return None

    m = matches[0]
    if filler_re.sub("", t[:m.start()] + t[m.end():]):  # 번호 말고 모르는 말이 남았다 -> GPT 로
        return None

    number = m.group(1) or m.group(2)
    return int(number) if number else PUMASI_ORDINAL_WORDS[m.group(0)]

def pick_by_order(order: int, items: list[dict]) -> Optional[dict]:
    if order == -1:
        return items[-1] if items else None
    return items[order - 1] if 1 <= order <= len(items) else None

HELP_REQUEST_ID_RE = re.compile(r"HR\d{3,}", re.IGNORECASE)

def find_by_help_request_id(text: str, items: list[dict]) -> tuple[bool, Optional[dict]]:
    """발화에 'HR004' 같은 ID 가 있으면 (True, 그 항목 또는 None). ID 가 없으면 (False, None)."""
    m = HELP_REQUEST_ID_RE.search(text or "")
    if not m:
        return False, None
    wanted = m.group(0).upper()
    return True, next((item for item in items if str(item.get("help_request_id", "")).upper() == wanted), None)

def find_unique_task_match(text: str, items: list[dict], filler_re: re.Pattern) -> Optional[dict]:
    """아는 말을 지우고 남은 말이 할 일(task)과 정확히/부분 일치하는 항목이 딱 하나면 그 항목."""
    core = filler_re.sub("", fast_text(text))
    if len(core) < 2:
        return None

    matches = [
        item for item in items
        if (task := compact(item.get("task"))) and (core in task or task in core)
    ]
    return matches[0] if len(matches) == 1 else None

def is_plain_request(text: str, filler_re: re.Pattern) -> bool:  # 아는 말만으로 된 발화 (조건·대상이 없다)
    return not filler_re.sub("", fast_text(text))

# 장소·날짜·기간·시간대 조건이 들어 있을 수 있는 말 (있으면 목록 검색 조건을 GPT 로 뽑는다)
PUMASI_FILTER_CUE_RE = re.compile(
    r"\d|오전|오후|아침|점심|저녁|종일|하루|오늘|내일|모레|글피|어제|이번주|다음주|담주|지난주|이번달|다음달|"
    r"주말|평일|[월화수목금토일]요일|에서|근처|장소"
)

def has_filter_cue(text: str) -> bool:
    # "1번", "2번째" 의 숫자는 날짜 조건이 아니다 (번호를 지운 뒤에 본다) [AI 수정] 261008
    return bool(PUMASI_FILTER_CUE_RE.search(PUMASI_ORDINAL_RE.sub("", fast_text(text))))


def pumasi_node(state: AppState):
    text = state.get("user_message", "").strip()

    # 지원 취소 진행 중: 취소할 품앗이를 고르는 단계 ("내가 지원한 고추 따기" 같은 답이 지원 내역 조회로 가지 않도록 가장 먼저 본다)
    if state.get("action") == "PUMASI_CANCEL_LIST":  # [AI 추가] 260928
        return {
            "pumasi_intent": "PUMASI_CANCEL",
            "active_flow": "pumasi"
        }

    # 지원 취소 진행 중: "정말 취소할까요?" 에 대한 답
    if state.get("action") == "pumasi_cancel_confirm":  # [AI 추가] 260928
        decision = classify_pumasi_choice(  # [AI 수정] 261008 GPT -> Jev
            "cancel_confirm", PUMASI_CANCEL_CONFIRM_CHOICE, {"user_message": text}
        )

        return {
            "pumasi_intent": "PUMASI_CANCEL",
            "pumasi_cancel_confirm": decision,
            "active_flow": "pumasi"
        }

    # 0. 사용자가 명시적으로 목록/지원내역 조회를 요청한 경우 (취소 의사가 담긴 말은 제외)
    if (is_my_application_request(text) or "품앗이 목록" in text) and not any(
        keyword in text for keyword in CANCEL_KEYWORDS
    ):
        return {
            "pumasi_intent": "PUMASI_LIST",
            "active_flow": "pumasi"
        }

    # 1. 이미 지원 목록을 보여준 상태 -> 다음 발화는 지원할 품앗이를 고르는 단계
    if state.get("action") == "PUMASI_APPLY_LIST":
        return {
            "pumasi_intent": "PUMASI_APPLY",
            "active_flow": "pumasi"
        }

    # 2. 이미 특정 품앗이를 선택하고 최종 확인을 기다리는 상태
    if state.get("action") == "pumasi_apply_confirm":
        decision = classify_pumasi_choice(  # [AI 수정] 261008 GPT -> Jev
            "apply_confirm", PUMASI_APPLY_CONFIRM_CHOICE, {"user_message": text}
        )

        return {
            "pumasi_intent": "PUMASI_APPLY",
            "pumasi_apply_confirm": decision,
            "active_flow": "pumasi"
        }

    # 3. 품앗이 충돌 선택 응답 대기 중
    if state.get("action") == "pumasi_apply_conflict_confirm":
        return {
            "pumasi_intent": "PUMASI_APPLY",
            "active_flow": "pumasi"
        }

    # 품앗이 모집 요청 최종 확인 대기 중
    # [AI 수정] 261008 진행 단계로 이미 정해지는 경우인데도 일반 의도 분류(GPT)를 먼저 부르던 것을 없앴다
    if state.get("action") == "pumasi_confirm":
        decision = classify_pumasi_choice(  # [AI 수정] 261008 GPT -> Jev
            "request_confirm", PUMASI_REQUEST_CONFIRM_CHOICE, {"user_message": text}
        )

        return {
            "pumasi_intent": "PUMASI_REQUEST",
            "pumasi_confirm": decision,
            "active_flow": "pumasi"
        }

    # 품앗이 요청 정보 수집 중
    if state.get("action") == "PUMASI_REQUEST_COLLECTING":
        return {
            "pumasi_intent": "PUMASI_REQUEST",
            "active_flow": "pumasi"
        }

    # 4. 그 외에만 일반 품앗이 의도 분류 [AI 수정] 261008 GPT -> Jev
    intent = classify_pumasi_choice("route", PUMASI_ROUTE_CHOICE, {"user_message": text})

    return {
        "pumasi_intent": intent,
        "active_flow": "pumasi"
    }

def route_after_pumasi(state: AppState):  # "PUMASI_REQUEST", "PUMASI_APPLY", "PUMASI_LIST", "PUMASI_CANCEL"
    return state.get("pumasi_intent")


# # 품앗이 목록 검색 조건 # # [AI 추가] 260928
# "장소가 마을회관인 것만", "25일 거", "이번 주 오후에 있는 거" 처럼 조건을 말하면 목록을 추려서 보여준다.
TIME_SLOT_LABELS = {"MORNING": "오전", "AFTERNOON": "오후", "ALL_DAY": "종일"}

class PumasiListFilter(BaseModel):
    place: Optional[str] = None  # 장소에 들어가는 말 (예: "마을회관")
    task: Optional[str] = None  # 할 일에 들어가는 말 (예: "고추")
    date_from: Optional[str] = None  # YYYY-MM-DD (이 날부터)
    date_to: Optional[str] = None  # YYYY-MM-DD (이 날까지)
    time_slot: Optional[Literal["MORNING", "AFTERNOON", "ALL_DAY"]] = None

pumasi_list_filter_model = model.with_structured_output(PumasiListFilter)

PUMASI_LIST_FILTER_SYSTEM = """
너는 사용자가 품앗이 목록을 어떤 조건으로 추려 보고 싶은지 추출한다.

- place: 장소 조건. 장소 이름만 뽑는다.
  "장소가 마을회관인 것만 보여줘" -> "마을회관"
- task: 할 일 조건. 일의 핵심 단어만 뽑는다.
  "고추 따는 거만" -> "고추", "감자 캐는 일 있나" -> "감자"
- date_from, date_to: 작업 날짜 조건. 반드시 YYYY-MM-DD 로 쓴다.
  하루만 말하면 두 값을 같은 날로 쓴다. ("25일 거" -> 둘 다 이번 달 25일)
  기간이면 시작일과 끝나는 날을 쓴다. ("25일부터 30일까지", "이번 주", "다음 주")
  한쪽만 말하면 그쪽만 쓴다. ("25일 이후" -> date_from 만, "30일까지" -> date_to 만)
  이번 주·다음 주는 월요일부터 일요일까지로 본다.
- time_slot: 오전/아침이면 MORNING, 오후면 AFTERNOON, 종일/하루 종일이면 ALL_DAY.

"품앗이", "지원", "목록", "보여줘" 같은 말은 조건이 아니다.
사용자가 말하지 않은 조건은 추측하지 말고 null 로 둔다.
"""

def extract_pumasi_list_filter(text: str) -> PumasiListFilter:
    found = pumasi_list_filter_model.invoke([
        SystemMessage(content=PUMASI_LIST_FILTER_SYSTEM),
        HumanMessage(content=f"{today_line()}\n사용자 발화: {text}")
    ])

    found.date_from, found.date_to = normalize_date_range(found.date_from, found.date_to)  # [AI 수정] 260929

    found.place = (found.place or "").strip() or None
    found.task = (found.task or "").strip() or None
    return found

def has_list_filter(f: PumasiListFilter | None) -> bool:
    return bool(f and (f.place or f.task or f.date_from or f.date_to or f.time_slot))

def matches_list_filter(item: dict, f: PumasiListFilter) -> bool:
    if f.place and compact(f.place) not in compact(item.get("place")) + compact(item.get("place_detail")):
        return False

    if f.task and compact(f.task) not in compact(item.get("task")):
        return False

    if f.time_slot and (item.get("time_slot") or {}).get("code") != f.time_slot:
        return False

    return in_date_range(str(item.get("work_date", ""))[:10], f.date_from, f.date_to)

def describe_list_filter(f: PumasiListFilter) -> str:  # 예: "마을회관, 9월 25일~9월 30일, 오후"
    parts = []
    if f.place:
        parts.append(f.place)
    if f.task:
        parts.append(f.task)

    if days := describe_date_range(f.date_from, f.date_to):
        parts.append(days)

    if f.time_slot:
        parts.append(TIME_SLOT_LABELS[f.time_slot])

    return ", ".join(parts)


# 품앗이 목록
def pumasi_list_node(state: AppState):
    all_pumasi = fetch_pumasi_list()
    pumasi = all_pumasi.copy()

    member_id = state.get("member_id")
    text = state.get("user_message", "").strip()

    # 내 지원 내역만 요청한 경우: 전체 품앗이 목록 없이 지원 내역만 보여준다
    my_only = is_my_application_request(text)

    # 검색 조건 (장소, 할 일, 날짜·기간, 시간대) [AI 추가] 260928
    # [AI 수정] 261008 "품앗이 뭐 있어?", "내 지원 내역 보여줘" 처럼 조건이 없는 말은 GPT 로 조건을 뽑지 않는다
    if is_plain_request(text, PUMASI_FAST_LIST_RE):
        print("[pumasi-fastpath] list without filter (filter extraction skipped)")
        list_filter = None
    else:
        list_filter = extract_pumasi_list_filter(text)
    filtered = has_list_filter(list_filter)

    if filtered:
        pumasi = [p for p in pumasi if matches_list_filter(p, list_filter)]

    # 전체 품앗이 목록
    if my_only:
        lines = []
    elif filtered:
        lines = [f"{describe_list_filter(list_filter)} 조건에 맞는 품앗이 목록이에요."]
    else:
        lines = ["품앗이 목록이에요."]

    if my_only:
        pass
    elif not pumasi:
        lines.append("해당 조건의 품앗이가 없어요.")
    else:
        for i, p in enumerate(pumasi, 1):
            lines.append(
                f'{i}. {p["task"]} / '
                f'{p["work_date"]} / '
                f'{p["time_slot"]["label"]} / '
                f'{p["place"]} / '
                f'{p["applied_count"]}/{p["headcount"]}명 / '
                f'{p["request_status"]["label"]}'
            )

    # 내 지원 목록
    # 지원 완료(APPLIED)와 지원 취소(CANCELLED)를 작업일까지 보여주고, 작업일이 지난 다음 날부터 뺀다.
    # [AI 수정] 261008 APPLIED 만 보여주도록 바뀌어 지원 취소 내역이 사라지던 것을 이전 정책대로 되돌림
    # (취소할 수 있는 목록은 my_cancelable_applications 에서 따로 APPLIED 만 고른다)
    # 모집 목록(모집 중·모집 완료만 옴)과 맞춰 보지 않고, 모집 정보가 함께 오는 내 지원 내역 API 를 쓴다.
    my_result = fetch_my_pumasi_application_items(member_id)
    today = now_kst().date().isoformat()
    my_applications = [
        application
        for application in (my_result.get("data", []) if my_result.get("success") else [])
        if application.get("status", {}).get("code") in ("APPLIED", "CANCELLED")
        and str(application.get("work_date", ""))[:10] >= today
        and (not filtered or matches_list_filter(application, list_filter))  # [AI 추가] 260928  [AI 수정] 260930
    ]

    if my_only:
        lines.append("내 품앗이 지원 내역이에요.")
    else:
        lines.append("")
        lines.append("[내 품앗이 지원 내역]")

    if not my_result.get("success"):
        lines.extend(my_result.get("user_sentences") or ["지원 내역을 불러오지 못했어요."])
    elif not my_applications:
        lines.append("해당 조건으로 지원한 품앗이가 없어요." if filtered else "현재 지원한 품앗이가 없어요.")  # [AI 수정] 260928
    else:
        for i, application in enumerate(my_applications, 1):
            lines.append(
                f'{i}. {application["task"]} / '
                f'{application["work_date"]} / '
                f'{application["time_slot"]["label"]} / '
                f'{application["place"]} / '
                f'{(application.get("status") or {}).get("label", "")}'  # [AI 수정] 261008 지원 완료 / 지원 취소
            )

    if not my_only:
        lines.append("")
        lines.append("궁금한 품앗이 요청사항이 있으면 말씀해 주세요.")

    # 내 지원 내역만 요청하면 백엔드가 내 품앗이 화면(E-10)으로, 아니면 지원 가능 목록 화면(E-06)으로 보낸다 [AI 수정] 260929
    # pumasi_help_request_list 는 지원 흐름의 지원 가능 목록 전용이라 여기서는 채우지 않는다 [AI 수정] 260929
    return {
        "my_pumasi_application_list": my_applications,  # [AI 추가] 260929
        "action": "PUMASI_MY_APPLICATION_LIST" if my_only else "PUMASI_HELP_REQUEST_LIST",
        "response": "\n".join(lines)
    }


# # 품앗이 지원 # #
class PumasiApplyDecision(BaseModel):
    has_target: bool  # False: 그냥 "품앗이 지원하고 싶다", True: 특정 품앗이를 지목
    help_request_id: str | None = None  # help_request_id: 지목한 품앗이가 목록에 존재하면 그 ID
    wants_filter: bool = False  # True: 장소·날짜 등 조건으로 목록을 추려 달라는 요청 [AI 추가] 260928

def pumasi_apply_node(state: AppState):
    text = state.get("user_message", "")

    # [백엔드 수정] 비회원(본인 확인 전)은 품앗이 목록만 볼 수 있고 지원은 회원 전용이다.
    if not state.get("member_id"):
        return {
            "response": "품앗이 지원은 본인 확인을 하신 뒤에 할 수 있어요. 목록은 볼 수 있어요.",
            "action": "PUMASI_APPLY_MEMBER_ONLY"
        }

    # 최종 확인 응답이 들어온 경우
    if state.get("action") == "pumasi_apply_confirm":
        decision = state.get("pumasi_apply_confirm")

        if decision == "confirm":
            return connect_backend_pumasi_apply(state)

        if decision == "reject":
            return {
                "response": "알겠습니다. 다른 품앗이를 골라 주세요.",
                "action": "PUMASI_APPLY_LIST"
            }

    # 충돌 선택 질문에 대한 후속 답변
    if state.get("pumasi_apply_phase") == "conflict_confirming":
        return {
            "selected_pumasi": state.get("selected_pumasi"),
            "action": "PUMASI_APPLY_SELECTED"
        }
    # [백엔드 확인] 260929 — 바로 위 pumasi_apply_phase 체크로 이미 대체된 옛 조건이라 삭제함.

    all_list = fetch_pumasi_list()  # 모의 데이터, 백엔드 연동

    # 지원 가능한 품앗이
    available_list = [
        item for item in all_list if item["request_status"]["code"] == "RECRUITING" and item["applied_count"] < item["headcount"]
    ]

    # 화면에 번호를 붙여 보여준 목록 ("2번 할게" 를 알아듣기 위해) [AI 추가] 260928
    shown_list = (state.get("pumasi_help_request_list") or []) if state.get("action") == "PUMASI_APPLY_LIST" else []

    # # fast path: GPT 없이 정해지는 경우 # # [AI 추가] 261008
    # B. 직전에 보여준 목록에서 번호로 고름 ("1번", "첫 번째 거 할게", "마지막 거")
    if shown_list and (order := parse_fast_order(text, PUMASI_FAST_APPLY_SELECT_RE)) is not None:
        picked = pick_by_order(order, shown_list)
        if picked is None:
            return {
                "response": f"목록에 {order}번은 없어요. 1번부터 {len(shown_list)}번 중에서 골라 주세요.",
                "pumasi_help_request_list": shown_list,
                "action": "PUMASI_APPLY_LIST"
            }
        print(f"[pumasi-fastpath] apply select by order {order} -> {picked['help_request_id']}")
        return select_apply_target(picked["help_request_id"], all_list, available_list)

    # C. 'HR004' 처럼 ID 를 직접 말함
    has_id, picked = find_by_help_request_id(text, all_list)
    if has_id:
        print("[pumasi-fastpath] apply select by help_request_id")
        return select_apply_target(picked["help_request_id"] if picked else None, all_list, available_list)

    # A. 대상·조건 없이 지원하고 싶다고만 말함 ("품앗이 지원하고 싶어", "일손 좀 돕고 싶어")
    if is_plain_request(text, PUMASI_FAST_APPLY_RE):
        print("[pumasi-fastpath] plain apply -> available list")
        return apply_list_response(available_list, None)

    # D. 할 일 이름으로 하나를 분명하게 지목함 ("고추 따기 할게" -> "고추밭 고추 따기")
    if picked := find_unique_task_match(text, all_list, PUMASI_FAST_APPLY_RE):
        print(f"[pumasi-fastpath] apply select by task -> {picked['help_request_id']}")
        return select_apply_target(picked["help_request_id"], all_list, available_list)

    # E. 장소·날짜·시간대 조건이 있어 보이면 지원 판단(GPT) 없이 조건만 뽑아 목록을 추린다
    if has_filter_cue(text):
        list_filter = extract_pumasi_list_filter(text)
        if has_list_filter(list_filter):
            print("[pumasi-fastpath] apply with filter (apply decision skipped)")
            return apply_list_response(available_list, list_filter)

    # # 그 밖에 의미로 판단해야 하는 경우만 GPT # #
    # LLM에게 비교할 품앗이 목록 제공
    task_list = "\n".join(  # [AI 수정] 260928
        f"- {item['help_request_id']}: {item['task']} / {item['work_date']} / "
        f"{item['time_slot']['label']} / {item['place']} "
        f"(상태: {item['request_status']['code']})"
        for item in all_list
    )

    shown_text = "\n".join(
        f"{i}번: {item['help_request_id']}" for i, item in enumerate(shown_list, start=1)
    ) or "(없음)"

    # [AI 수정] 260928
    prompt = f"""
사용자가 품앗이 지원에 대해 말하고 있다.

사용자 발화:
{text}

현재 품앗이:
{task_list}

사용자에게 번호를 붙여 보여준 목록:
{shown_text}

판단:
1. 사용자가 단순히 품앗이에 지원하고 싶다고만 말하면
   has_target=false

2. 사용자가 장소, 할 일, 날짜, 기간, 시간대 같은 조건으로
   목록을 추려서 보여 달라고 하면 ("마을회관인 것만 보여줘", "25일 거 있나", "이번 주 걸로")
   has_target=false, wants_filter=true

3. 특정 품앗이 항목 하나를 골라 지원하려고 하면
   has_target=true

4. 특정 품앗이가 현재 목록의 항목과 의미상 일치하면
   해당 help_request_id를 반환한다.
   번호("2번", "첫 번째")로 말하면 번호를 붙여 보여준 목록에서 찾는다.

5. 특정 품앗이를 말했지만 목록에 해당하는 항목이 없으면
   has_target=true,
   help_request_id=null
"""

    decision = model.with_structured_output(
        PumasiApplyDecision
    ).invoke(prompt)

    # 1. 특정 항목을 말하지 않은 경우 → 지원 가능 목록 (조건을 말했으면 그 조건으로 추린다)
    if not decision.has_target or decision.wants_filter:  # [AI 수정] 260928
        list_filter = extract_pumasi_list_filter(text) if decision.wants_filter else None  # [AI 추가] 260928
        return apply_list_response(available_list, list_filter)  # [AI 수정] 261008 fast path 와 같은 목록 출력을 함께 쓴다

    # 2~5. 지목한 항목 확인 [AI 수정] 261008 fast path 와 같은 확인을 함께 쓴다
    return select_apply_target(decision.help_request_id, all_list, available_list)

def apply_list_response(available_list: list[dict], list_filter: Optional[PumasiListFilter]) -> dict:  # 지원 가능 목록 (조건이 있으면 추린다)
    filtered = has_list_filter(list_filter)

    if filtered:
        available_list = [item for item in available_list if matches_list_filter(item, list_filter)]

        if not available_list:
            return {
                "response": (
                    f"{describe_list_filter(list_filter)} 조건에 맞는 지원 가능한 품앗이가 없어요.\n"
                    "다른 조건으로 찾아보시겠어요?"
                ),
                "pumasi_help_request_list": [],
                "action": "PUMASI_APPLY_LIST"
            }

    if not available_list:
        return {
            "response": "현재 지원 가능한 품앗이가 없습니다.",
            "pumasi_help_request_list": []
        }

    lines = [
        f"{describe_list_filter(list_filter)} 조건으로 지원할 수 있는 품앗이입니다."
        if filtered
        else "지금 지원할 수 있는 품앗이입니다."
    ]

    for i, item in enumerate(available_list, start=1):
        remaining = item["headcount"] - item["applied_count"]

        lines.append(  # 공개된 작업의 날짜·장소·내용·현황
            f"{i}. {item['task']} / "
            f"{item['work_date']} / "
            f"{item['time_slot']['label']} / "
            f"{item['place']} / "
            f"남은 인원 {remaining}명"
        )

    lines.append("어떤 품앗이에 지원하시겠어요?")

    return {
        "pumasi_help_request_list": available_list,
        "response": "\n".join(lines),
        "action": "PUMASI_APPLY_LIST"
    }

def select_apply_target(help_request_id: Optional[str], all_list: list[dict], available_list: list[dict]) -> dict:  # 지목한 품앗이 확인
    # 2. 특정 항목을 말했지만 존재하지 않음
    if help_request_id is None:
        return {
            "response": "말씀하신 품앗이는 현재 등록되어 있지 않습니다.",
            "action": "PUMASI_APPLY_NOT_FOUND"
        }

    # 3. 존재하는 항목 찾기 (번호로 골랐어도 방금 불러온 최신 목록에서 다시 찾는다)
    selected = next(
        (
            item for item in all_list
            if item["help_request_id"] == help_request_id
        ),
        None
    )

    if selected is None:
        return {
            "response": "말씀하신 품앗이는 현재 등록되어 있지 않습니다.",
            "action": "PUMASI_APPLY_NOT_FOUND"
        }

    # 4. 있지만 현재 지원 불가
    if selected["request_status"]["code"] != "RECRUITING" or selected["applied_count"] >= selected["headcount"]:
        return {
            "response": (
                f"{selected['task']} 품앗이는 "
                "현재 지원할 수 없습니다."
            ),
            "action": "PUMASI_APPLY_UNAVAILABLE"
        }

    # 5. 존재하고 지원 가능
    return {
        "selected_pumasi": selected,
        "pumasi_help_request_list": available_list,
        "action": "PUMASI_APPLY_SELECTED"
    }

def route_after_pumasi_apply(state: AppState):  # (라우팅 함수) 품앗이 선택할지 말지 결정
    action = state.get("action")

    if action == "PUMASI_APPLY_SELECTED":
        return "selected"

    return "end"

# 품앗이 지원 최종 확인 단계
# [AI 수정] 261008 GPT PumasiApplyConfirmDecision -> Jev
PUMASI_APPLY_CONFIRM_CHOICE = Choice(
    instructions="'이 품앗이에 지원하시겠어요?'라는 질문에 대한 사용자 응답을 분류한다.",
    criteria={
        "confirm": "현재 품앗이 지원 내용을 그대로 확정한다. 예: 응, 네, 그래, 할게, 지원해, 좋아, 그렇게 해",
        "reject": "이 품앗이에 지원하지 않는다. 예: 아니, 안 할래, 다른 거 볼래, 지원하지 않을래, 됐어",
    },
)

def select_pumasi_apply_node(state: AppState):  # 품앗이 지원 항목 선택
    selected = state.get("selected_pumasi")

    if not selected:
        return {
            "response": "선택한 품앗이를 확인할 수 없습니다."
        }

    return {
        "selected_pumasi": selected
    }

def is_same_or_overlapping_slot(slot1: str, slot2: str) -> bool:  # 겹치는 시간대 확인 함수 (260924 추가)
    if slot1 == slot2:
        return True

    if "ALL_DAY" in (slot1, slot2):
        return True

    return False

def check_pumasi_apply_conflict_node(state: AppState):  # 선택한 품앗이가 일정이 충돌하는지 확인
    selected = state.get("selected_pumasi")
    member_id = state.get("member_id")

    if not selected or not member_id:
        return {
            "conflicting_pumasi": None
        }

    my_schedule = fetch_my_confirmed_pumasi_schedule(member_id)

    conflict_request = next(
        (
            item for item in my_schedule
            if (
                item["work_date"] == selected["work_date"]
                and is_same_or_overlapping_slot(
                    item["time_slot"]["code"],
                    selected["time_slot"]["code"]
                )
                and item["help_request_id"]
                    != selected["help_request_id"]
            )
        ),
        None
    )

    return {
        "conflicting_pumasi": conflict_request
    }

def is_conflict_pumasi(state: AppState):  # (라우팅 함수) 품앗이 일정이 충돌하는지 확인
    if state.get("conflicting_pumasi") is not None:
        return "conflict"

    return "normal"

def confirm_pumasi_apply_node(state: AppState):  # 선택한 품앗이 확정 (충돌 없음)
    selected = state.get("selected_pumasi")

    if not selected:
        return {
            "response": "선택한 품앗이를 확인할 수 없습니다."
        }

    response = (
        f"'{selected['task']}' 품앗이에 지원하시겠어요?\n"
        f"날짜: {selected['work_date']}\n"
        f"시간: {selected['time_slot']['label']}\n"
        f"장소: {selected['place']}"
    )

    return {
        "response": response,
        "action": "pumasi_apply_confirm",
        "pumasi_apply_confirm": None
    }

def route_after_confirm_pumasi_apply(state: AppState):  # (라우팅 함수) 선택한 품앗이 확정할지 말지
    """
    품앗이 지원 최종 확인 결과에 따른 라우팅
    - confirm -> END
    - reject  -> pumasi_apply
    """

    decision = state.get("pumasi_apply_confirm")

    if decision == "confirm":
        return "confirm"

    if decision == "reject":
        return "reject"

    return "wait"

# 확정하면 백엔드로 전송
def connect_backend_pumasi_apply(state: AppState):  # 모의 데이터 이용
    selected = state.get("selected_pumasi")
    member_id = state.get("member_id")

    if not selected or not member_id:
        return {
            "response": "품앗이 지원 정보를 확인할 수 없습니다.",
            "action": "PUMASI_APPLY_FAILED"
        }
    
    # [AI 추가] 260925
    member_id = str(member_id)  # 다른 타입이더라도 무조건 문자열로 받을 수 있도록

    help_request_id = selected["help_request_id"]
    request_version = selected["request_version"]
    
    # 모의 데이터용
    if settings.use_mock:
        # 이미 같은 품앗이에 지원했는지 확인
        duplicated = any(
            application.get("help_request_id") == help_request_id
            and application.get("applicant_member_id") == member_id
            and application.get("application_status") == "CONFIRMED"
            for application in MOCK_PUMASI_HELP_APPLICATION
        )

        if duplicated:
            return {
                "response": "이미 이 품앗이에 지원하셨어요.",
                "action": "PUMASI_APPLY_DUPLICATE"
            }

        # 저장 직전 최신 모집 상태 확인
        current_request = next(
            (
                item
                for item in MOCK_PUMASI_HELP_REQUEST_LIST
                if item["help_request_id"] == help_request_id
            ),
            None
        )

        if current_request is None:
            return {
                "response": "해당 품앗이를 찾을 수 없습니다.",
                "action": "PUMASI_APPLY_FAILED"
            }

        if (
            current_request["request_status"]["code"] != "RECRUITING"
            or current_request["applied_count"] >= current_request["headcount"]
        ):
            return {
                "response": "아쉽지만 지금은 이 품앗이에 지원할 수 없어요.",
                "action": "PUMASI_APPLY_UNAVAILABLE"
            }

        now = datetime.now().astimezone().isoformat()

        new_application = {
            "application_id": (
                f"HA{len(MOCK_PUMASI_HELP_APPLICATION) + 1:03d}"
            ),
            "help_request_id": help_request_id,
            "applicant_member_id": member_id,
            "applied_request_version": current_request["request_version"],
            "application_status": "CONFIRMED",
            "note": None,
            "replaced_application_id": None,
            "cancelled_at": None,
            "applied_at": now,
            "updated_at": now,
        }

        MOCK_PUMASI_HELP_APPLICATION.append(new_application)

        # 모집 지원 인원 증가
        current_request["applied_count"] += 1
        current_request["request_version"] += 1

        # 정원이 찼으면 상태도 갱신
        if current_request["applied_count"] >= current_request["headcount"]:
            current_request["request_status"] = {
                "code": "FULL",
                "label": "모집 완료"
            }

        return {
            "response": (
                f"{current_request['task']} 품앗이에 "
                "지원이 완료됐어요."
            ),
            "action": "PUMASI_APPLY_COMPLETED",
            "help_request_id": help_request_id,  # [백엔드 수정] 화면 이동(E-09) 뒤 프론트가 바로 조회할 수 있게
        }

    # 백엔드용
    session_token = state.get("session_token")
    
    if not session_token:
        return {
            "response": "로그인 정보를 확인할 수 없습니다.",
            "action": "PUMASI_APPLY_FAILED"
        }
    
    try:
        response = requests.post(
            f"{settings.backend_base_url}/help-requests/"
            f"{help_request_id}/applications",
            json={
                "member_id": member_id,  # 260924 추가
                "mode": "submit",
                "request_version": request_version,
                "confirmed": True,
                "replace_application_id": None,
                "note": None
            },
            # [백엔드 수정] 세션 토큰 + 단말 키(X-Kiosk-Key). 백엔드는 세션이 발급된 단말의 키도 함께 검사한다.
            headers={**auth_headers(), "Authorization": f"Bearer {session_token}"},
            timeout=5
        )

        # 404 / 409는 마감, 기한 경과, 중복 지원, 버전 불일치 등 사용자에게 안내할 수 있는 업무 오류 (260924 추가)
        # [백엔드 수정] 401/403(비회원의 지원 시도, 세션 문제)도 안내 문장이 오므로 같은 방식으로 처리
        if response.status_code in (401, 403, 404, 409):
            error_data = response.json()

            user_sentences = error_data.get("user_sentences") or []

            return {
                "response": (
                    "\n".join(user_sentences)
                    if user_sentences
                    else error_data.get(
                        "message",
                        "품앗이 지원을 처리하지 못했어요."
                    )
                ),
                "action": "PUMASI_APPLY_FAILED"
            }

        # 그 외 HTTP 오류만 예외 처리
        response.raise_for_status()
        result = response.json()
    
        return {
            "response": (
                f"{selected['task']} 품앗이에 지원이 완료됐어요."
            ),
            "action": "PUMASI_APPLY_COMPLETED",
            # [백엔드 수정] 화면 이동(E-09) 뒤 프론트가 바로 조회할 수 있게
            "help_request_id": selected["help_request_id"],
        }
    
    except requests.RequestException:
        return {
            "response": "지원 저장 중 문제가 생겼어요. 다시 시도해 주세요.",
            "action": "PUMASI_APPLY_FAILED"
        }

# 품앗이 일정 충돌 있음
# [AI 수정] 261008 GPT PumasiApplyConflictDecision -> Python fast path + Jev
PUMASI_APPLY_CONFLICT_CHOICE = Choice(
    instructions=(
        "사용자는 같은 시간대의 두 품앗이 중 하나를 고르고 있다. "
        "1번은 기존에 이미 지원한 품앗이(existing_task), 2번은 새로 지원하려고 고른 품앗이(new_task)다. "
        "사용자가 품앗이 이름을 직접 말하면 두 이름과 비교해서 판단한다."
    ),
    criteria={
        "keep": "기존에 지원한 1번 품앗이를 그대로 유지한다. 예: 1번 할게, 기존 거 할게, 원래 하던 걸로 할게, 먼저 지원한 거",
        "change": "기존 지원을 취소하고 새로 고른 2번 품앗이로 바꾼다. 예: 2번 할게, 새 거 할게, 지금 고른 거, 새로 바꿀게",
    },
)

PUMASI_CONFLICT_SELECT_RE = _fast_words(
    *PUMASI_SELECT_COMMON_WORDS, "할게요", "할게", "할래요", "할래", "하겠습니다", "로할게", "참여할게", "갈게",
)
PUMASI_CONFLICT_KEEP_RE = re.compile(r"기존|원래|먼저지원|먼저한|하던|그대로|유지")
PUMASI_CONFLICT_CHANGE_RE = re.compile(r"새|지금고른|방금고른|바꿀|바꿔|변경|교체")
PUMASI_CONFLICT_UNSURE_RE = re.compile(r"안|말고|아니|싫")  # "새 거 말고" 처럼 뒤집는 말이 있으면 Jev 로

def parse_fast_conflict(text: str) -> Optional[str]:  # 분명한 답이면 "keep" / "change", 아니면 None
    order = parse_fast_order(text, PUMASI_CONFLICT_SELECT_RE)
    if order in (1, 2):
        return "keep" if order == 1 else "change"

    t = fast_text(text)
    if PUMASI_CONFLICT_UNSURE_RE.search(t):
        return None

    keep = bool(PUMASI_CONFLICT_KEEP_RE.search(t))
    change = bool(PUMASI_CONFLICT_CHANGE_RE.search(t))
    if keep != change:
        return "keep" if keep else "change"

    return None

# 품앗이 지원 충돌 상황
def handle_pumasi_apply_conflict_node(state: AppState):
    conflict = state.get("conflicting_pumasi")
    selected = state.get("selected_pumasi")
    text = state.get("user_message", "").strip()

    if not conflict or not selected:
        return {
            "response": "품앗이 시간 충돌 정보를 확인할 수 없습니다."
        }

    # 두 번째 진입:
    # 충돌 질문 이후 사용자가 기존/신규 중 하나를 선택한 경우
    if state.get("pumasi_apply_phase") == "conflict_confirming":
        # [AI 수정] 261008 "1번", "기존 거", "새 거로 바꿀게" 같은 분명한 답은 규칙으로, 품앗이 이름을 말했거나 애매하면 Jev 로
        t = fast_text(text)
        mentions_task = any(
            word in t
            for task in (conflict["task"], selected["task"])
            for word in str(task).split()
            if len(word) >= 2
        )
        decision = None if mentions_task else parse_fast_conflict(text)

        if decision:
            print(f"[pumasi-fastpath] conflict -> {decision}")
        else:
            decision = classify_pumasi_choice("apply_conflict", PUMASI_APPLY_CONFLICT_CHOICE, {
                "user_message": text,
                "existing_task": conflict["task"],
                "new_task": selected["task"],
            })

        return {
            "pumasi_apply_confirm_conflict": decision,
            "pumasi_apply_phase": None
        }

    # 첫 번째 진입
    response = (
        "이미 같은 시간대에 지원한 품앗이가 있습니다.\n\n"
        f"1. {conflict['task']}\n"
        f"2. {selected['task']}\n\n"
        "어느 품앗이에 참여하시겠어요?"
    )

    return {
        "response": response,
        "action": "pumasi_apply_conflict_confirm",
        "pumasi_apply_phase": "conflict_confirming",
        "pumasi_apply_confirm_conflict": None
    }

def route_after_confirm_pumasi_apply_conflict(state: AppState):  # (라우팅 함수) 충돌이 있을 때 지금 지원한 것으로 교체할지, 유지할지
    decision = state.get("pumasi_apply_confirm_conflict")

    if decision == "change":
        return "change"
    if decision == "keep":
        return "keep"

    return "wait"

def connect_backend_pumasi_apply_conflict(state: AppState):  # 260924 수정
    conflict = state.get("conflicting_pumasi")
    selected = state.get("selected_pumasi")
    member_id = state.get("member_id")
    session_token = state.get("session_token")

    if not conflict or not selected or not member_id:
        return {
            "response": "품앗이 변경 정보를 확인할 수 없습니다.",
            "action": "PUMASI_APPLY_FAILED"
        }
    
    # [AI 추가] 260925
    member_id = str(member_id)  # 다른 타입이더라도 무조건 문자열로 받을 수 있도록
    
    old_application_id = conflict.get("application_id")

    if not old_application_id:
        return {
            "response": "기존 품앗이 지원 정보를 확인할 수 없습니다.",
            "action": "PUMASI_APPLY_FAILED"
        }

    try:
        result = change_pumasi_application(
            member_id=member_id,
            old_application_id=old_application_id,
            new_help_request_id=selected["help_request_id"],
            request_version=selected["request_version"],
            session_token=session_token
        )

    # [AI] 260925 추가
    except BackendUserError as e:
        return {
            "response": e.message,
            "action": "PUMASI_APPLY_FAILED"
        }

    except requests.RequestException:
        return {
            "response": "품앗이 지원 변경 중 문제가 생겼어요.",
            "action": "PUMASI_APPLY_FAILED"
        }

    if not result.get("success"):  # 260924 수정
        user_sentences = result.get("user_sentences") or []

        return {
            "response": (
                "\n".join(user_sentences)
                if user_sentences
                else result.get(
                    "message",
                    "품앗이 지원을 변경하지 못했습니다."
                )
            ),
            "action": "PUMASI_APPLY_FAILED"
        }

    return {
        "response": (
            f"{selected['task']} 품앗이로 지원을 변경했어요."
        ),
        "action": "PUMASI_APPLY_COMPLETED",
        "help_request_id": selected["help_request_id"],  # [백엔드 수정] 화면 이동(E-09) 뒤 프론트가 바로 조회할 수 있게

        # 충돌 관련 state 정리
        "conflicting_pumasi": None,
        "pumasi_apply_confirm_conflict": None,
        "pumasi_apply_phase": None,
        "selected_pumasi": None
    }

def keep_pumasi_apply_conflict_node(state: AppState):  # 기존에 지원했던 품앗이 유지를 명시하는 노드
    conflict = state.get("conflicting_pumasi")

    return {
        "response": (
            f"알겠습니다. 기존에 지원한 "
            f"'{conflict['task']}' 품앗이를 그대로 유지할게요."
            if conflict
            else "기존 품앗이 지원을 그대로 유지할게요."
        ),
        "action": "PUMASI_APPLY_COMPLETED",
        # [백엔드 수정] 화면 이동(E-09) 뒤 프론트가 바로 조회할 수 있게 (기존 지원을 그대로 유지한 것)
        "help_request_id": conflict.get("help_request_id") if conflict else None,
        "selected_pumasi": None,
        "conflicting_pumasi": None,
        "pumasi_apply_confirm_conflict": None,
        "pumasi_apply_phase": None
    }



# # 품앗이 요청 # #
class PumasiRequestInfo(BaseModel):
    time_slot_code: Optional[Literal[
        "MORNING",
        "AFTERNOON",
        "ALL_DAY"
    ]] = None

    time_slot_label: Optional[str] = None
    place: Optional[str] = None
    task: Optional[str] = None
    equipment: Optional[str] = None
    headcount: Optional[int] = None
    apply_deadline_at: Optional[str] = None
    work_date: Optional[str] = None
    stop: bool = False  # 모집 등록을 그만두겠다는 뜻이면 True


pumasi_request_info_model = model.with_structured_output(
    PumasiRequestInfo
)

# [AI 수정] 260929
PUMASI_REQUEST_INFO_SYSTEM = """
사용자가 품앗이 도우미를 모집하기 위해 말한 정보에서
다음 항목만 추출하라.

- time_slot_code:
  오전이면 MORNING
  오후이면 AFTERNOON
  하루 종일/종일이면 ALL_DAY

- time_slot_label:
  MORNING이면 "오전"
  AFTERNOON이면 "오후"
  ALL_DAY이면 "종일"

- place:
  품앗이를 진행할 장소

- task:
  도와줄 사람이 해야 할 일

- equipment:
  필요한 도구 또는 준비물
  필요 없다고 하면 "없음"

- headcount:
  필요한 인원 수. 정수로 반환

- apply_deadline_at:
  지원자를 모집할 마감 일시
  "9월 24일", "내일까지", "오늘 저녁 6시까지"처럼 사용자가 모집 마감 시점을 말하면 해당 값을 추출한다.
  반드시 YYYY-MM-DDTHH:MM:SS+09:00 로 쓴다. ("오늘 저녁 6시까지" -> 오늘 날짜T18:00:00+09:00)

- work_date:
  실제 품앗이를 진행할 날짜.
  "9월 25일", "내일", "이번 주 금요일"처럼 사용자가 작업 날짜를 말하면 추출한다.
  반드시 YYYY-MM-DD 로 쓴다. 이번 주·다음 주는 월요일부터 일요일까지로 본다.

- stop:
  모집 등록 자체를 그만두겠다는 뜻이면 true. 이때 다른 항목은 모두 null로 둔다.
  예: "아 됐다 필요없겠다", "됐어", "그만할래", "안 할래", "모집 안 해도 되겠다"
  단, 준비물을 묻는 중에 "필요 없어", "없어"처럼 준비물이 없다는 답은 stop이 아니라 equipment="없음"이다.

사용자가 말하지 않은 정보는 추측하지 말고 null로 반환한다.
"""

# [AI 수정] 261008 GPT PumasiRequestConfirmDecision -> Jev (모집 정보 추출 PumasiRequestInfo 는 GPT 유지)
PUMASI_REQUEST_CONFIRM_CHOICE = Choice(
    instructions="품앗이 모집 요청의 최종 내용을 보여주고 '다음 내용으로 모집할까요?'라고 물은 뒤의 사용자 응답을 분류한다.",
    criteria={
        "confirm": "현재 내용 그대로 모집 요청을 등록한다. 예: 응, 그래, 그렇게 해, 등록해줘, 맞아",
        "reject": "모집 요청 자체를 하지 않는다. 예: 아니 됐어, 취소할래, 그만할게, 등록하지 말자",
        "modify": "현재 내용 중 일부를 바꾼다. 예: 장소를 바꿀래, 세 명 말고 두 명으로 해줘, 시간을 오후로 바꿀래",
    },
)

def pumasi_request_node(state: AppState):
    text = state.get("user_message", "").strip()

    # [백엔드 수정] 비회원(본인 확인 전)은 품앗이 모집을 등록할 수 없다 (회원 전용)
    if not state.get("member_id"):
        return {
            "response": "품앗이 모집은 본인 확인을 하신 뒤에 할 수 있어요.",
            "action": "PUMASI_REQUEST_MEMBER_ONLY",
            "pumasi_request_state": None,
            "pumasi_missing_fields": None,
            "pumasi_confirm": None
        }

    # 모집 등록을 중간에 그만두는 경우: 모으던 내용을 비우고 바로 종료한다
    stopped = {
        "response": "알겠어요. 품앗이 모집은 그만둘게요.",
        "action": "PUMASI_REQUEST_STOPPED",
        "pumasi_request_state": None,
        "pumasi_missing_fields": [],
        "pumasi_confirm": None
    }

    # 모집 요청 최종 확인 응답
    if state.get("action") == "pumasi_confirm":
        if state.get("pumasi_confirm") == "reject":
            return stopped

        return {
            "action": "pumasi_confirm"
        }

    current_request = state.get("pumasi_request_state") or {}

    # 현재 질문 중인 missing field
    missing_fields = state.get("pumasi_missing_fields", [])
    expected_field = missing_fields[0] if missing_fields else None

    extraction_input = f"""
{today_line()}
현재 수집해야 하는 항목: {expected_field}

사용자 응답:
{text}

현재 수집해야 하는 항목이 명시되어 있다면
사용자 응답을 그 항목의 값으로 우선 해석하라.
"""

    extracted = pumasi_request_info_model.invoke([
        SystemMessage(content=PUMASI_REQUEST_INFO_SYSTEM),
        HumanMessage(content=extraction_input)
    ])

    if extracted.stop:
        return stopped

    updated_request = current_request.copy()

    if extracted.time_slot_code:
        updated_request["time_slot"] = {
            "code": extracted.time_slot_code,
            "label": extracted.time_slot_label
        }

    if extracted.place:
        updated_request["place"] = extracted.place

    if extracted.task:
        updated_request["task"] = extracted.task

    if extracted.equipment:
        updated_request["equipment"] = extracted.equipment

    if extracted.headcount is not None:
        updated_request["headcount"] = extracted.headcount

    if extracted.apply_deadline_at:
        updated_request["apply_deadline_at"] = extracted.apply_deadline_at

    if extracted.work_date:
        updated_request["work_date"] = extracted.work_date
    
    # Mock 테스트용 보정:
    # 현재 모집 마감일을 묻고 있는데 모델이 추출하지 못하면
    # 사용자 발화를 그대로 저장
    if (
        expected_field == "apply_deadline_at"
        and not updated_request.get("apply_deadline_at")
        and text
    ):
        updated_request["apply_deadline_at"] = text

    return {
        "pumasi_request_state": updated_request,
        "action": "PUMASI_REQUEST_COLLECTING"
    }

def route_after_pumasi_request(state: AppState):
    # [백엔드 수정] 비회원(본인 확인 전)이면 안내 후 종료
    if state.get("action") == "PUMASI_REQUEST_MEMBER_ONLY":
        return "end"

    # 모집 등록을 중간에 그만두면 안내 후 종료
    if state.get("action") == "PUMASI_REQUEST_STOPPED":
        return "end"

    if (state.get("action") == "pumasi_confirm" and state.get("pumasi_confirm") is not None):
        return "confirm"

    return "check"

def check_request_node(state: AppState):
    request = state.get("pumasi_request_state", {})

    required_fields = [
        "work_date",
        "time_slot",
        "place",
        "task",
        "equipment",
        "headcount",
        "apply_deadline_at"
    ]

    missing_fields = [
        field
        for field in required_fields
        if not request.get(field)
    ]

    return {
        "pumasi_missing_fields": missing_fields
    }

def check_request_required_fields(state: AppState):  # 라우팅 함수: 정보가 충분한지 불충분한지 결정
    missing_fields = state.get("pumasi_missing_fields", [])

    if missing_fields:
        return "missing"

    return "enough"

def describe_deadline(value) -> str:  # "2026-10-01T18:00:00+09:00" -> "10월 1일 오후 6시까지" [AI 추가] 260930
    try:
        dt = datetime.fromisoformat(str(value))
    except ValueError:
        return str(value)  # 날짜로 읽히지 않으면(사용자 발화 그대로 저장된 경우) 그대로 보여 준다

    dt = dt.astimezone(KST) if dt.tzinfo else dt
    meridiem = "오전" if dt.hour < 12 else "오후"
    hour = dt.hour % 12 or 12
    minute = f" {dt.minute}분" if dt.minute else ""
    return f"{dt.month}월 {dt.day}일 {meridiem} {hour}시{minute}까지"

def confirm_pumasi_request_node(state: AppState):  # 사용자에게 품앗이 지원 최종 확정을 확인받는 노드
    request = state.get("pumasi_request_state", {})

    work_date = request.get("work_date", "")
    time_slot = request.get("time_slot", {})
    time_label = time_slot.get("label", "")
    place = request.get("place", "")
    task = request.get("task", "")
    equipment = request.get("equipment", "")
    headcount = request.get("headcount", "")
    deadline = describe_deadline(request.get("apply_deadline_at", ""))  # [AI 수정] 260930

    response = (
        "다음 내용으로 품앗이 사람을 모집할까요?\n\n"
        f"- 날짜: {work_date}\n"
        f"- 시간: {time_label}\n"
        f"- 장소: {place}\n"
        f"- 할 일: {task}\n"
        f"- 필요 도구: {equipment}\n"
        f"- 모집 인원: {headcount}명\n"
        f"- 모집 마감: {deadline}"
    )

    return {
        "response": response,
        "action": "pumasi_confirm"
    }

def confirm_pumasi_request(state: AppState):  # 라우팅 함수: 사용자가 품앗이 지원을 최종 확정할지 말지 결정
    # 최종 승인: connect_backend 노드로
    # 수정/거절: pumasi 노드로 복귀

    decision = state.get("pumasi_confirm")
    print("사용자 최종 검토 (품앗이)")

    if decision == "confirm":
        return "confirm"

    if decision in ["reject", "modify"]:
        return "reject"

    return "wait"

def pumasi_request_missing_node(state: AppState):
    missing_fields = state.get("pumasi_missing_fields", [])

    if not missing_fields:
        return {
            "response": "필요한 품앗이 모집 정보가 모두 확인되었습니다.",
            "action": "PUMASI_REQUEST_COLLECTED"
        }

    field = missing_fields[0]

    question_map = {
        "work_date": "품앗이는 언제 진행하실 건가요?",
        "time_slot": "품앗이는 오전에 하실 건가요, 오후에 하실 건가요?",
        "place": "품앗이를 어디에서 진행하실 건가요?",
        "task": "어떤 일을 도와줄 사람을 모집하시나요?",
        "equipment": "필요한 도구나 준비물이 있나요? 없으면 '없음'이라고 말씀해 주세요.",
        "headcount": "몇 명을 모집하시나요?",
        "apply_deadline_at": "품앗이 지원은 언제까지 받을까요?"
    }

    return {
        "response": question_map.get(
            field,
            "품앗이 모집에 필요한 정보를 더 말씀해 주세요."
        ),
        "action": "PUMASI_REQUEST_COLLECTING"
    }


def connect_backend_pumasi_request_node(state: AppState):
    request = state.get("pumasi_request_state") or {}

    # [백엔드 수정] 회원 전용 등 백엔드 오류는 안내 문장으로 응답하고 입력 중이던 상태를 정리한다
    try:
        result = create_pumasi_request(request)
    except BackendUserError as e:
        return {
            "response": e.message,
            "action": "PUMASI_REQUEST_FAILED",
            "pumasi_request_state": None,
            "pumasi_missing_fields": None,
            "pumasi_confirm": None
        }

    if not result["success"]:
        return {
            "response": "품앗이 모집 요청을 등록하지 못했어요.",
            "action": "PUMASI_REQUEST_FAILED"
        }

    return {
        "response": f"'{request['task']}' 품앗이 모집 요청이 등록됐어요.",
        "action": "PUMASI_REQUEST_COMPLETED",
        # [백엔드 수정] 화면 이동(E-05) 뒤 프론트가 바로 조회할 수 있게
        "help_request_id": result["request"].get("help_request_id"),
        "pumasi_request_state": None,
        "pumasi_missing_fields": None,
        "pumasi_confirm": None
    }


# # 품앗이 지원 취소 # # (260928)
# 흐름 (턴마다 START 에서 다시 시작하므로 action 으로 단계를 이어간다)
# 1턴: "지원한거 취소할래" -> pumasi_cancel (지원 중인 품앗이 목록 표시, action=PUMASI_CANCEL_LIST)
# 2턴: "고추 따기" / "첫 번째" -> pumasi_cancel (선택) -> check_cancel (정말 취소할지 질문, action=pumasi_cancel_confirm)
# 3턴: "응" / "아니" -> pumasi_node 에서 confirm/reject 분류 -> pumasi_cancel -> check_cancel
#       -> confirm: connect_backend_pumasi_cancel / reject: 취소하지 않고 끝
class PumasiCancelSelectDecision(BaseModel):
    help_request_id: str | None = None  # 목록에서 지목한 품앗이의 ID. 못 찾으면 None
    stop: bool = False  # 취소를 그만두겠다는 뜻이면 True

pumasi_cancel_select_model = model.with_structured_output(PumasiCancelSelectDecision)

# [AI 수정] 261008 GPT PumasiCancelConfirmDecision -> Jev
PUMASI_CANCEL_CONFIRM_CHOICE = Choice(
    instructions="'이 품앗이 지원을 정말 취소할까요?'라는 질문에 대한 사용자 응답을 분류한다.",
    criteria={
        "confirm": "지원을 취소하는 데 동의한다. 예: 응, 그래, 취소해, 빼줘, 안 할래",
        "reject": "취소하지 않고 지원을 그대로 둔다. 예: 아니, 그냥 둬, 할게, 안 취소해",
    },
)

def my_cancelable_applications(member_id: str) -> dict:
    """취소할 수 있는 내 지원 = 지원 완료(APPLIED) 상태이고 작업일이 아직 지나지 않은 것."""
    result = fetch_my_pumasi_application_items(member_id)
    if not result.get("success"):
        return result

    today = now_kst().date().isoformat()
    return {
        "success": True,
        "data": [
            application
            for application in result.get("data", [])
            if application.get("status", {}).get("code") == "APPLIED"
            and str(application.get("work_date", ""))[:10] >= today
        ],
    }

# 취소를 그만두는 말 ("됐어", "그냥 둘래", "취소 안 할래") [AI 추가] 261008
PUMASI_CANCEL_STOP_RE = re.compile(
    r"됐어|됐다|됐습니다|됐고|그냥둘래|그냥둬|그냥놔|그대로둘래|그대로둬|냅둘래|냅둬|놔둘래|놔둬|"
    r"안취소|취소안|취소하지말|취소하지않|취소말|그만둘래|관둘래"
)

def parse_fast_cancel_target(text: str, cancel_list: list[dict], selecting: bool) -> Optional[PumasiCancelSelectDecision]:
    """규칙으로 정해지면 결과를, 정해지지 않으면 None (그때만 GPT). [AI 추가] 261008
    selecting: 목록을 보여준 뒤 고르는 단계 (이때만 '됐어' 를 취소 중단으로 본다)"""
    order = parse_fast_order(text, PUMASI_FAST_CANCEL_SELECT_RE)

    # 1) 취소 자체를 그만두는 말
    if selecting and order is None and PUMASI_CANCEL_STOP_RE.search(fast_text(text)):
        return PumasiCancelSelectDecision(stop=True)

    # 2) 번호·서수 (목록 밖 번호면 대상 없음)
    if order is not None:
        picked = pick_by_order(order, cancel_list)
        return PumasiCancelSelectDecision(help_request_id=picked["help_request_id"] if picked else None)

    # 3) help_request_id 직접
    has_id, picked = find_by_help_request_id(text, cancel_list)
    if has_id:
        return PumasiCancelSelectDecision(help_request_id=picked["help_request_id"] if picked else None)

    # 4) 할 일 이름 정확/부분 일치 (하나만 맞을 때)
    if picked := find_unique_task_match(text, cancel_list, PUMASI_FAST_CANCEL_RE):
        return PumasiCancelSelectDecision(help_request_id=picked["help_request_id"])

    # 대상 없이 취소하고 싶다고만 말함 ("품앗이 지원한 거 취소할래") -> 목록을 보여준다
    if not selecting and is_plain_request(text, PUMASI_FAST_CANCEL_RE):
        return PumasiCancelSelectDecision()

    return None

def select_cancel_target(text: str, cancel_list: list[dict], selecting: bool = True) -> PumasiCancelSelectDecision:
    fast = parse_fast_cancel_target(text, cancel_list, selecting)  # [AI 추가] 261008
    if fast is not None:
        print("[pumasi-fastpath] cancel target", fast.model_dump())
        return fast

    # 5) 그래도 어느 항목인지 애매할 때만 GPT 의미 매칭
    task_list = "\n".join(
        f"{i}. {item['help_request_id']}: {item['task']} / {item['work_date']} / "
        f"{item['time_slot']['label']} / {item['place']}"
        for i, item in enumerate(cancel_list, start=1)
    )

    prompt = f"""
사용자가 지원했던 품앗이 중 취소할 것을 고르고 있다.

사용자 발화:
{text}

지원 중인 품앗이 (번호. ID: 내용):
{task_list}

판단:
1. 사용자가 번호("첫 번째", "2번")나 내용·날짜·장소로 목록의 항목을 지목하면
   그 항목의 help_request_id 를 반환한다.
2. 어느 항목인지 알 수 없으면 help_request_id=null.
3. 취소를 그만두겠다는 뜻("됐어", "그냥 둘래", "안 취소할래")이면 stop=true.
"""
    return pumasi_cancel_select_model.invoke(prompt)

def pumasi_cancel_node(state: AppState):  # 취소할 품앗이 목록을 보여주고, 사용자가 고른 품앗이를 찾는다
    text = state.get("user_message", "").strip()
    action = state.get("action")

    if not state.get("member_id"):
        return {
            "response": "품앗이 지원 취소는 본인 확인을 하신 뒤에 할 수 있어요.",
            "action": "PUMASI_CANCEL_MEMBER_ONLY"
        }

    # 3턴: "정말 취소할까요?" 에 대한 답이 들어온 경우 -> check_cancel 에서 처리
    if action == "pumasi_cancel_confirm":
        return {}

    # 2턴: 목록을 보여준 뒤 사용자가 취소할 품앗이를 고르는 경우
    if action == "PUMASI_CANCEL_LIST":
        cancel_list = state.get("pumasi_cancel_list") or []
        decision = select_cancel_target(text, cancel_list)

        if decision.stop:
            return {
                "response": "알겠어요. 품앗이 지원은 그대로 둘게요.",
                "action": "PUMASI_CANCEL_KEPT",
                "pumasi_cancel_list": [],
                "selected_pumasi_cancel": None
            }

        selected = next(
            (item for item in cancel_list if item["help_request_id"] == decision.help_request_id),
            None
        )
        if selected is None:
            return {
                "response": "어떤 품앗이를 취소할지 잘 모르겠어요. 목록에서 번호나 이름으로 말씀해 주세요.",
                "action": "PUMASI_CANCEL_LIST"
            }

        return {
            "selected_pumasi_cancel": selected,
            "action": "PUMASI_CANCEL_SELECTED"
        }

    # 1턴: 취소 의사를 밝힌 경우 -> 지원 중인 품앗이 목록
    result = my_cancelable_applications(state.get("member_id"))
    if not result.get("success"):
        return {
            "response": "\n".join(result.get("user_sentences") or ["지원 내역을 불러오지 못했어요."]),
            "action": "PUMASI_CANCEL_FAILED"
        }

    cancel_list = result["data"]
    if not cancel_list:
        return {
            "response": "지금 취소할 수 있는 품앗이 지원이 없어요.",
            "action": "PUMASI_CANCEL_EMPTY",
            "pumasi_cancel_list": []
        }

    # 발화에서 이미 특정 품앗이를 지목했다면 목록 없이 바로 확인 질문으로 간다 ("고추 따기 지원한거 취소할래")
    # [AI 수정] 261008 대상 없이 취소하고 싶다고만 말하면 GPT 없이 바로 목록을 보여준다
    decision = select_cancel_target(text, cancel_list, selecting=False)
    selected = next(
        (item for item in cancel_list if item["help_request_id"] == decision.help_request_id),
        None
    )
    if selected is not None:
        return {
            "pumasi_cancel_list": cancel_list,
            "selected_pumasi_cancel": selected,
            "action": "PUMASI_CANCEL_SELECTED"
        }

    lines = ["지원하신 품앗이예요."]
    for i, item in enumerate(cancel_list, start=1):
        lines.append(
            f"{i}. {item['task']} / "
            f"{item['work_date']} / "
            f"{item['time_slot']['label']} / "
            f"{item['place']}"
        )
    lines.append("어떤 품앗이 지원을 취소하시겠어요?")

    return {
        "pumasi_cancel_list": cancel_list,
        "selected_pumasi_cancel": None,
        "response": "\n".join(lines),
        "action": "PUMASI_CANCEL_LIST"
    }

def route_after_pumasi_cancel(state: AppState):  # (라우팅 함수) 취소할 품앗이가 정해졌거나 확인 답이 왔으면 check_cancel
    if state.get("action") in ("PUMASI_CANCEL_SELECTED", "pumasi_cancel_confirm"):
        return "check"

    return "end"

def check_cancel_node(state: AppState):  # 선택한 품앗이 지원을 취소할 것인지 묻는 노드
    selected = state.get("selected_pumasi_cancel")

    if not selected:
        return {
            "response": "취소할 품앗이를 확인할 수 없어요.",
            "action": "PUMASI_CANCEL_FAILED",
            "pumasi_cancel_confirm": None
        }

    # 3턴: 확인 질문에 대한 답
    if state.get("action") == "pumasi_cancel_confirm":
        if state.get("pumasi_cancel_confirm") == "reject":
            return {
                "response": f"알겠어요. '{selected['task']}' 품앗이 지원은 그대로 둘게요.",
                "action": "PUMASI_CANCEL_KEPT",
                "pumasi_cancel_list": [],
                "selected_pumasi_cancel": None
            }

        return {}  # confirm -> connect_backend_pumasi_cancel

    # 2턴: 확인 질문
    return {
        "response": (
            f"'{selected['task']}' 품앗이 지원을 정말 취소할까요?\n"
            f"날짜: {selected['work_date']}\n"
            f"시간: {selected['time_slot']['label']}\n"
            f"장소: {selected['place']}"
        ),
        "action": "pumasi_cancel_confirm",
        "pumasi_cancel_confirm": None
    }

def route_after_check_cancel(state: AppState):  # (라우팅 함수) 취소 확정 / 거절 / 답 대기
    if state.get("action") == "pumasi_cancel_confirm" and state.get("pumasi_cancel_confirm") == "confirm":
        return "confirm"

    if state.get("action") == "PUMASI_CANCEL_KEPT":
        return "reject"

    return "wait"

def connect_backend_pumasi_cancel_node(state: AppState):  # 품앗이 취소 사항을 백엔드에 전달
    selected = state.get("selected_pumasi_cancel")
    clear = {
        "pumasi_cancel_list": [],
        "selected_pumasi_cancel": None,
        "pumasi_cancel_confirm": None
    }

    try:
        result = cancel_existing_pumasi_application(state, selected["help_request_id"])
    except BackendUserError as e:  # 마감 지남, 이미 처리된 지원 등
        return {**clear, "response": e.message, "action": "PUMASI_CANCEL_FAILED"}
    except requests.RequestException:
        return {
            **clear,
            "response": "품앗이 지원을 취소하지 못했어요. 잠시 후 다시 시도해 주세요.",
            "action": "PUMASI_CANCEL_FAILED"
        }

    if not result.get("success"):
        return {
            **clear,
            "response": result.get("message") or "취소할 품앗이 지원 내역을 찾지 못했어요.",
            "action": "PUMASI_CANCEL_FAILED"
        }

    return {
        **clear,
        "response": f"'{selected['task']}' 품앗이 지원을 취소했어요.",
        "action": "PUMASI_CANCEL_COMPLETED"
    }