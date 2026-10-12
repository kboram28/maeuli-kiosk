import json  # [AI 추가] 261012
import re  # [AI 추가] 261008
from typing import Literal, Optional
from pydantic import BaseModel
from datetime import datetime, timedelta  # [AI 추가] 260928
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
    compact, describe_date_range, in_date_range, korean_day, normalize_date_range, today_line, valid_day,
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
        # [AI 추가] 261012 결과 보고는 모집한 사람이 품앗이가 끝난 뒤 누가 왔는지 알리는 것 (API-HLP-12, 내 품앗이 화면)
        "PUMASI_RESULT_REPORT": (
            "본인이 모집한 품앗이가 끝난 뒤, 누가 와서 일했는지 등 결과를 보고하려는 경우. "
            "예: 품앗이 결과 보고할래, 결과 알려줄게, 누가 왔는지 알려줄게, 어제 품앗이 다 끝났어 결과 올릴게."
        ),
    },
)

# 아래 GPT 분류 정의는 모델 비교 스크립트(scripts/bench_llm_models.py)에서 쓰므로 남겨 둔다 (노드에서는 위 Jev 를 쓴다)
class PumasiDecision(BaseModel):
    intent: Literal["PUMASI_REQUEST", "PUMASI_APPLY", "PUMASI_LIST", "PUMASI_CANCEL", "PUMASI_RESULT_REPORT"]  # [AI 수정] 260928 [AI 수정] 261012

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

- PUMASI_RESULT_REPORT:
  - 사용자가 본인이 모집한 품앗이가 끝난 뒤, 누가 와서 일했는지 등 결과를 보고하려는 경우.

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

[PUMASI_RESULT_REPORT]
- "품앗이 결과 보고할래" -> PUMASI_RESULT_REPORT
- "결과 알려줄게" -> PUMASI_RESULT_REPORT
- "누가 왔는지 알려줄게" -> PUMASI_RESULT_REPORT
"""

# 내 지원 내역 조회 요청 키워드 (이 경우 전체 품앗이 목록 없이 내 지원 내역만 보여준다)
# [백엔드 수정] 260930 — "신청"도 "지원"과 같은 뜻으로 자주 쓰는데(예: "내가 신청한 목록") 이 목록에
# 없어서 전체 품앗이 목록까지 같이 보여주는 문제가 있었음 -> "신청" 계열 표현 추가
MY_APPLICATION_KEYWORDS = [
    "지원 내역", "지원내역", "지원한 내역",
    "내가 지원한", "내 지원",
    "참여 내역", "참여내역",
    "신청 내역", "신청내역", "신청한 내역",
    "내가 신청한", "내 신청", "신청한 목록",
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
    "다시",  # [AI 추가] 261012 "다시 목록 보여줘" (끝난 일 뒤의 '다시'는 PUMASI_DONE_ACTIONS 에서 먼저 본다)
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


# # 끝난 일 뒤의 "다시 …" # # [AI 추가] 261012
# 지원 완료 뒤 "다시 수락할게" 를 새 지원으로 받아 전체 목록을 보여주던 문제.
# 같은 품앗이에 다시 지원(중복)·다시 취소·같은 모집 다시 등록은 할 수 없으므로, 대상을 말하지 않았으면 무엇인지 되묻는다.
PUMASI_DONE_ACTIONS = ("PUMASI_APPLY_COMPLETED", "PUMASI_CANCEL_COMPLETED", "PUMASI_REQUEST_COMPLETED")
PUMASI_REPEAT_RE = re.compile(r"다시|또|한번더")

def is_repeat_request(text: str) -> bool:
    """'다시/또' 가 들어간 말인데, '다시'를 빼면 목록 보기나 취소 요청이 아닌 경우 ("다시 목록 보여줘" 는 목록으로)."""
    if not PUMASI_REPEAT_RE.search(fast_text(text)):
        return False
    rest = PUMASI_REPEAT_RE.sub("", fast_text(text))
    return not is_plain_request(rest, PUMASI_FAST_LIST_RE) and not is_plain_request(rest, PUMASI_FAST_CANCEL_RE)

def names_apply_target(text: str, items: list[dict]) -> bool:  # 번호·ID·할 일 이름·날짜/장소 조건 중 하나라도 말했는지
    rest = PUMASI_REPEAT_RE.sub("", fast_text(text))
    return (
        find_by_help_request_id(text, items)[0]
        or find_unique_task_match(rest, items, PUMASI_FAST_APPLY_RE) is not None
        or has_filter_cue(rest)
    )

def repeat_clarify_response(state: AppState) -> dict:
    last = state.get("selected_pumasi") or {}
    done_task = last.get("task") if last.get("help_request_id") == state.get("help_request_id") else None
    done = (
        f"'{done_task}' 품앗이 지원은 이미 완료됐어요.\n"
        if done_task and state.get("action") == "PUMASI_APPLY_COMPLETED"
        else ""
    )
    return {
        "response": done + "어떤 품앗이를 말씀하시는지 알려 주세요.",
        "action": "PUMASI_APPLY_CLARIFY"
    }


# 품앗이 노드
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

        # 확인과 상관없는 다른 요청("결과 알려줄게"): 모집 내용은 그대로 두고 그 기능으로 간다 [AI 추가] 261012
        # 다시 모집 얘기면 요약을 다시 보여준다 (hold)
        if decision == "other":
            if intent := other_pumasi_intent(text):
                return {
                    "pumasi_intent": intent,
                    "pumasi_confirm": None,
                    "active_flow": "pumasi"
                }
            decision = "hold"

        return {
            "pumasi_intent": "PUMASI_REQUEST",
            "pumasi_confirm": decision,
            "active_flow": "pumasi"
        }

    # 품앗이 요청 정보 수집 중
    # [AI 수정] 261012 묻는 항목에 대한 답의 성격(slot_answer)을 여기서 본다. 다른 품앗이 기능 요청이면
    # 모집 내용은 그대로 두고 그 기능으로 보낸다 (pumasi_request 노드에서는 다른 기능으로 갈 수 없다).
    # 명백한 값·즉시 출동 요청은 pumasi_request 가 Python 으로 처리하므로 Jev 를 부르지 않는다.
    if state.get("action") == "PUMASI_REQUEST_COLLECTING":
        missing_fields = state.get("pumasi_missing_fields") or []
        expected_field = missing_fields[0] if missing_fields else None
        disposition = None

        handled_by_python = (
            (expected_field in ("work_date", "time_slot") and is_immediate_request(text))
            or parse_request_answer(text, expected_field) is not None
        )
        if expected_field and not handled_by_python:
            disposition = classify_pumasi_choice(
                "slot_answer", PUMASI_SLOT_ANSWER_CHOICE, {"expected_field": expected_field, "user_message": text}
            )
            if disposition == "OTHER" and (intent := other_pumasi_intent(text)):
                return {
                    "pumasi_intent": intent,
                    "pumasi_slot_answer": None,
                    "active_flow": "pumasi"
                }

        return {
            "pumasi_intent": "PUMASI_REQUEST",
            "pumasi_slot_answer": disposition,
            "active_flow": "pumasi"
        }

    # 직전에 품앗이 목록/검색 결과를 보여준 상태: 일반 의도 분류보다 그 결과를 문맥으로 먼저 본다 [AI 추가] 261012
    last_list = state.get("pumasi_last_list")  # 이 값이 없던 때의 대화(None)는 문맥 없이 처리한다
    if state.get("action") == "PUMASI_HELP_REQUEST_LIST" and last_list is not None:

        # 결과가 없었다: "도와줄 수 있는 사람이 없네" 같은 말을 새 모집으로 바로 만들지 않는다
        if not last_list:
            followup = classify_pumasi_choice(
                "empty_list_followup", PUMASI_EMPTY_LIST_FOLLOWUP_CHOICE, {"user_message": text}
            )
            return {
                "pumasi_intent": EMPTY_LIST_FOLLOWUP_INTENTS[followup],
                "pumasi_list_followup": followup if followup == "COMMENT" else None,
                "active_flow": "pumasi"
            }

        # 보여준 결과에 대고 "나도 참여할게", "2번 할게" -> 지원 (목록을 다시 보자는 말은 빼고)
        plain_apply = is_plain_request(text, PUMASI_FAST_APPLY_RE) and not is_plain_request(text, PUMASI_FAST_LIST_RE)
        if plain_apply or parse_fast_order(text, PUMASI_FAST_APPLY_SELECT_RE) is not None:
            print("[pumasi-fastpath] apply to the list just shown")
            return {
                "pumasi_intent": "PUMASI_APPLY",
                "active_flow": "pumasi"
            }

    # 지원·취소·모집이 끝난 뒤 "다시 수락할게" 처럼 대상 없이 '다시'만 말함 -> 지원 노드에서 어떤 품앗이인지 되묻는다 [AI 추가] 261012
    if state.get("action") in PUMASI_DONE_ACTIONS and is_repeat_request(text):
        return {
            "pumasi_intent": "PUMASI_APPLY",
            "active_flow": "pumasi"
        }

    # 직전에 품앗이 목록/검색 결과를 보여준 상태: 일반 의도 분류보다 그 결과를 문맥으로 먼저 본다 [AI 추가] 261012
    last_list = state.get("pumasi_last_list")  # 이 값이 없던 때의 대화(None)는 문맥 없이 처리한다
    if state.get("action") == "PUMASI_HELP_REQUEST_LIST" and last_list is not None:

        # 결과가 없었다: "도와줄 수 있는 사람이 없네" 같은 말을 새 모집으로 바로 만들지 않는다
        if not last_list:
            followup = classify_pumasi_choice(
                "empty_list_followup", PUMASI_EMPTY_LIST_FOLLOWUP_CHOICE, {"user_message": text}
            )
            return {
                "pumasi_intent": EMPTY_LIST_FOLLOWUP_INTENTS[followup],
                "pumasi_list_followup": followup if followup == "COMMENT" else None,
                "active_flow": "pumasi"
            }

        # 보여준 결과에 대고 "나도 참여할게", "2번 할게" -> 지원 (목록을 다시 보자는 말은 빼고)
        plain_apply = is_plain_request(text, PUMASI_FAST_APPLY_RE) and not is_plain_request(text, PUMASI_FAST_LIST_RE)
        if plain_apply or parse_fast_order(text, PUMASI_FAST_APPLY_SELECT_RE) is not None:
            print("[pumasi-fastpath] apply to the list just shown")
            return {
                "pumasi_intent": "PUMASI_APPLY",
                "active_flow": "pumasi"
            }

    # 지원·취소·모집이 끝난 뒤 "다시 수락할게" 처럼 대상 없이 '다시'만 말함 -> 지원 노드에서 어떤 품앗이인지 되묻는다 [AI 추가] 261012
    if state.get("action") in PUMASI_DONE_ACTIONS and is_repeat_request(text):
        return {
            "pumasi_intent": "PUMASI_APPLY",
            "active_flow": "pumasi"
        }

    # 4. 그 외에만 일반 품앗이 의도 분류 [AI 수정] 261008 GPT -> Jev
    intent = classify_pumasi_choice("route", PUMASI_ROUTE_CHOICE, {"user_message": text})

    return {
        "pumasi_intent": intent,
        "active_flow": "pumasi"
    }

def other_pumasi_intent(text: str) -> Optional[str]:  # [AI 추가] 261012
    """모집 도중 나온 다른 요청이 모집이 아닌 품앗이 기능(결과 보고·목록·지원·취소)이면 그 intent, 아니면 None."""
    intent = classify_pumasi_choice("route", PUMASI_ROUTE_CHOICE, {"user_message": text})
    return None if intent == "PUMASI_REQUEST" else intent

def route_after_pumasi(state: AppState):  # "PUMASI_REQUEST", "PUMASI_APPLY", "PUMASI_LIST", "PUMASI_CANCEL", "PUMASI_RESULT_REPORT"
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


# # 목록 검색 조건: Python 먼저 # # [AI 추가] 261012
# 1) 지금 목록에 있는 할 일 이름 2) 장소 이름 3) 시간대 4) 날짜(오늘·내일·10월 20일…) 로 조건이 다 정해지면 GPT 를 부르지 않는다.
# 모르는 말이 남으면(기간, '밤', 목록에 없는 이름 등) 기존대로 GPT 로 조건을 뽑는다.
# 목록을 추리는 조건이므로 부분 일치가 여러 품앗이에 걸리면 걸리는 것을 모두 보여준다 (한 건을 골라 지원하는 것은 지원 흐름에서 따로 확인한다).
LIST_CORE_PARTICLE_RE = re.compile(r"^(?:에서|에|으로|로)|(?:에서|에|으로|로|은|는|이|가|을|를|만|인)$")

def find_list_filter(text: str, items: list[dict], filler_re: re.Pattern = PUMASI_FAST_LIST_RE) -> Optional[PumasiListFilter]:
    t = answer_text(text)
    found_filter = PumasiListFilter()

    if REQUEST_DATE_RE.search(t):  # 날짜는 하루만 (기간·여러 날짜는 GPT)
        found = take_request_date(t)
        if found is None or found[0] is None:
            return None
        day, t, _ = found
        found_filter.date_from = found_filter.date_to = day.isoformat()

    if REQUEST_TIME_SLOT_RE.search(t):
        found = take_request_time_slot(t)
        if found is None:
            return None
        found_filter.time_slot = found[0]["time_slot"]["code"]
        t = found[1]

    core = filler_re.sub("", fast_text(t))  # 조건이 아닌 말(품앗이·보여줘·거…)을 뺀 나머지 = 할 일 또는 장소 이름
    if LIST_CORE_PARTICLE_RE.sub("", core):  # 조사만 남았으면("오후에 하는 거" -> "에") 이름 조건은 없다
        for word in dict.fromkeys((core, LIST_CORE_PARTICLE_RE.sub("", core))):  # "창고에서" -> "창고"
            if len(word) < 2:
                continue
            tasks = {item.get("task") for item in items if word in compact(item.get("task"))}
            if tasks:  # 한 가지 일에만 맞으면 안내 문장에 그 이름을 그대로 쓴다 ("고추따" -> "고추밭 고추 따기")
                found_filter.task = tasks.pop() if len(tasks) == 1 else word
                break
            places = {item.get("place") for item in items if word in compact(item.get("place"))}
            if places or any(word in compact(item.get("place_detail")) for item in items):
                found_filter.place = places.pop() if len(places) == 1 else word
                break
        else:
            return None

    return found_filter if has_list_filter(found_filter) else None

def pumasi_list_filter(text: str, items: list[dict], filler_re: re.Pattern = PUMASI_FAST_LIST_RE) -> PumasiListFilter:
    found = find_list_filter(text, items, filler_re)
    if found is not None:
        print("[pumasi-fastpath] list filter by python", found.model_dump(exclude_none=True))
        return found
    return extract_pumasi_list_filter(text)

def pumasi_item_line(i: int, p: dict) -> str:  # 모집 목록 한 줄
    return (
        f'{i}. {p["task"]} / '
        f'{p["work_date"]} / '
        f'{p["time_slot"]["label"]} / '
        f'{p["place"]} / '
        f'{p["applied_count"]}/{p["headcount"]}명 / '
        f'{p["request_status"]["label"]}'
    )

# 빈 검색 결과 뒤의 말 (Jev). 혼잣말·감탄을 새 모집 요청으로 바로 만들지 않는다 [AI 추가] 261012
PUMASI_EMPTY_LIST_FOLLOWUP_CHOICE = Choice(
    instructions=(
        "어르신이 품앗이 목록을 조건으로 찾아봤는데 맞는 품앗이가 하나도 없었다. "
        "그 바로 뒤에 한 말이 무엇을 하려는 것인지 하나만 고른다."
    ),
    criteria={
        "SEARCH": "다른 조건으로 다시 찾거나 목록을 보려 한다. 예: 마을회관 거는 있어?, 다른 날은?, 전체 목록 보여줘, 내일 거 찾아줘",
        "REQUEST": "직접 새 품앗이 모집을 올리겠다고 분명히 말한다. 예: 그럼 내가 모집할래, 사람 구해줘, 새로 모집 올려줘",
        "APPLY": "다른 품앗이에 지원하겠다고 말한다. 예: 그럼 다른 거 지원할래, 지원할 수 있는 거 보여줘",
        "CANCEL": "이미 지원한 품앗이를 취소하겠다고 말한다. 예: 지원한 거 취소할래, 그럼 내가 지원한 거 뺄래",
        "RESULT_REPORT": "본인이 모집한 품앗이의 결과를 보고하겠다고 말한다. 예: 결과 알려줄게, 누가 왔는지 알려줄게",  # [AI 추가] 261012
        "COMMENT": "결과에 대한 혼잣말·감탄·확인이고 무엇을 하겠다는 요청은 없다. 예: 없네, 도와줄 수 있는 사람이 없네, 아쉽다, 그렇구나",
    },
)
EMPTY_LIST_FOLLOWUP_INTENTS = {
    "SEARCH": "PUMASI_LIST", "REQUEST": "PUMASI_REQUEST", "APPLY": "PUMASI_APPLY", "CANCEL": "PUMASI_CANCEL", "COMMENT": "PUMASI_LIST",
    "RESULT_REPORT": "PUMASI_RESULT_REPORT",
}


# 품앗이 목록
def pumasi_list_node(state: AppState):
    text = state.get("user_message", "").strip()

    # 빈 검색 결과 뒤의 혼잣말 ("도와줄 수 있는 사람이 없네"): 무엇을 할지 고르게 한다 [AI 추가] 261012
    if state.get("pumasi_list_followup") == "COMMENT":
        return {
            "response": "다른 조건으로 찾아볼까요, 아니면 새 품앗이를 모집할까요?",
            "action": "PUMASI_HELP_REQUEST_LIST",  # 직전 검색 결과(빈 목록)를 문맥으로 계속 둔다
            "pumasi_list_followup": None
        }

    # 내 지원 내역만 요청한 경우: 전체 품앗이 목록 없이 지원 내역만 보여준다
    # [AI 수정] 261012 일반 목록·검색에는 내 지원 내역을 붙이지 않는다 (명시적으로 요청할 때만)
    if is_my_application_request(text):
        return my_application_list_response(state, text)

    all_pumasi = fetch_pumasi_list()
    pumasi = all_pumasi.copy()

    # 검색 조건 (장소, 할 일, 날짜·기간, 시간대) [AI 추가] 260928
    # [AI 수정] 261008 "품앗이 뭐 있어?" 처럼 조건이 없는 말은 GPT 로 조건을 뽑지 않는다
    # [AI 수정] 261012 목록에 있는 이름·명백한 날짜/시간대로 정해지는 조건도 GPT 없이
    if is_plain_request(text, PUMASI_FAST_LIST_RE):
        print("[pumasi-fastpath] list without filter (filter extraction skipped)")
        list_filter = None
    else:
        list_filter = pumasi_list_filter(text, all_pumasi)
    filtered = has_list_filter(list_filter)

    if filtered:
        pumasi = [p for p in pumasi if matches_list_filter(p, list_filter)]

    if filtered:
        lines = [f"{describe_list_filter(list_filter)} 조건에 맞는 품앗이 목록이에요."]
    else:
        lines = ["품앗이 목록이에요."]

    if not pumasi:
        lines.append("해당 조건의 품앗이가 없어요.")
    else:
        lines.extend(pumasi_item_line(i, p) for i, p in enumerate(pumasi, 1))

    lines.append("")
    lines.append("궁금한 품앗이 요청사항이 있으면 말씀해 주세요.")

    # 지원 가능 목록 화면(E-06)으로 보낸다 [AI 수정] 260929
    # pumasi_help_request_list 는 지원 흐름의 지원 가능 목록 전용이라 여기서는 채우지 않는다 [AI 수정] 260929
    # 보여준 목록(검색 결과)은 다음 턴의 "나도 참여할게", "2번 할게" 가 가리킬 수 있도록 남긴다 [AI 추가] 261012
    return {
        "pumasi_last_list": pumasi,
        "pumasi_list_followup": None,
        "action": "PUMASI_HELP_REQUEST_LIST",
        "response": "\n".join(lines)
    }

def my_application_list_response(state: AppState, text: str) -> dict:  # 내 지원 내역 (E-10)
    # 지원 완료(APPLIED)와 지원 취소(CANCELLED)를 작업일까지 보여주고, 작업일이 지난 다음 날부터 뺀다.
    # [AI 수정] 261008 APPLIED 만 보여주도록 바뀌어 지원 취소 내역이 사라지던 것을 이전 정책대로 되돌림
    # (취소할 수 있는 목록은 my_cancelable_applications 에서 따로 APPLIED 만 고른다)
    # 모집 목록(모집 중·모집 완료만 옴)과 맞춰 보지 않고, 모집 정보가 함께 오는 내 지원 내역 API 를 쓴다.
    my_result = fetch_my_pumasi_application_items(state.get("member_id"))
    today = now_kst().date().isoformat()
    my_applications = [
        application
        for application in (my_result.get("data", []) if my_result.get("success") else [])
        if application.get("status", {}).get("code") in ("APPLIED", "CANCELLED")
        and str(application.get("work_date", ""))[:10] >= today
    ]

    # 검색 조건 [AI 추가] 260928 [AI 수정] 261012 내 지원 내역 안의 이름·날짜로 먼저 찾는다
    if is_plain_request(text, PUMASI_FAST_LIST_RE):
        list_filter = None
    else:
        list_filter = pumasi_list_filter(text, my_applications)
    filtered = has_list_filter(list_filter)
    if filtered:
        my_applications = [a for a in my_applications if matches_list_filter(a, list_filter)]

    lines = ["내 품앗이 지원 내역이에요."]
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

    # 내 지원 내역만 요청하면 백엔드가 내 품앗이 화면(E-10)으로 보낸다 [AI 수정] 260929
    return {
        "my_pumasi_application_list": my_applications,  # [AI 추가] 260929
        "pumasi_list_followup": None,
        "action": "PUMASI_MY_APPLICATION_LIST",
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

    # 끝난 일 뒤에 대상 없이 "다시 …" -> 새 지원으로 넘기지 않고 어떤 품앗이인지 묻는다 [AI 추가] 261012
    if state.get("action") in PUMASI_DONE_ACTIONS and is_repeat_request(text) and not names_apply_target(text, all_list):
        print("[pumasi-fastpath] repeat without target -> clarify")
        return repeat_clarify_response(state)

    # 끝난 일 뒤에 대상 없이 "다시 …" -> 새 지원으로 넘기지 않고 어떤 품앗이인지 묻는다 [AI 추가] 261012
    if state.get("action") in PUMASI_DONE_ACTIONS and is_repeat_request(text) and not names_apply_target(text, all_list):
        print("[pumasi-fastpath] repeat without target -> clarify")
        return repeat_clarify_response(state)

    # 지원 가능한 품앗이
    available_list = [
        item for item in all_list if item["request_status"]["code"] == "RECRUITING" and item["applied_count"] < item["headcount"]
    ]

    # 화면에 번호를 붙여 보여준 목록 ("2번 할게" 를 알아듣기 위해) [AI 추가] 260928
    shown_list = (state.get("pumasi_help_request_list") or []) if state.get("action") == "PUMASI_APPLY_LIST" else []
    # 직전에 일반 목록/검색 결과를 보여줬다면 그 목록이 번호·"나도 참여할게" 가 가리키는 대상이다 [AI 추가] 261012
    after_list = state.get("action") == "PUMASI_HELP_REQUEST_LIST" and state.get("pumasi_last_list") is not None
    if after_list:
        shown_list = state["pumasi_last_list"]
    # 직전에 일반 목록/검색 결과를 보여줬다면 그 목록이 번호·"나도 참여할게" 가 가리키는 대상이다 [AI 추가] 261012
    after_list = state.get("action") == "PUMASI_HELP_REQUEST_LIST" and state.get("pumasi_last_list") is not None
    if after_list:
        shown_list = state["pumasi_last_list"]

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
    # [AI 추가] 261012 직전 검색 결과가 있으면 그 결과를 대상으로 본다 ("창고에 쌀 포대 옮기기 보여줘" -> "나도 참여할게")
    if after_list and is_plain_request(text, PUMASI_FAST_APPLY_RE):
        return apply_from_shown_list(shown_list, all_list, available_list)

    if is_plain_request(text, PUMASI_FAST_APPLY_RE):
        print("[pumasi-fastpath] plain apply -> available list")
        return apply_list_response(available_list, None)

    # D. 할 일 이름으로 하나를 분명하게 지목함 ("고추 따기 할게" -> "고추밭 고추 따기")
    if picked := find_unique_task_match(text, all_list, PUMASI_FAST_APPLY_RE):
        print(f"[pumasi-fastpath] apply select by task -> {picked['help_request_id']}")
        return select_apply_target(picked["help_request_id"], all_list, available_list)

    # E. 장소·날짜·시간대 조건이 있어 보이면 지원 판단(GPT) 없이 조건만 뽑아 목록을 추린다
    # [AI 수정] 261012 목록의 이름·명백한 날짜/시간대로 정해지면 조건 추출 GPT 도 부르지 않는다
    # [AI 수정] 261012 목록의 이름·명백한 날짜/시간대로 정해지면 조건 추출 GPT 도 부르지 않는다
    if has_filter_cue(text):
        list_filter = pumasi_list_filter(text, all_list, PUMASI_FAST_APPLY_RE)
        list_filter = pumasi_list_filter(text, all_list, PUMASI_FAST_APPLY_RE)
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

def apply_from_shown_list(shown_list: list[dict], all_list: list[dict], available_list: list[dict]) -> dict:  # [AI 추가] 261012
    """직전에 보여준 목록/검색 결과에 대고 대상 없이 지원하겠다고 함."""
    # 1건: 그 품앗이가 대상 (모집 완료 등 지원할 수 없으면 select_apply_target 이 알려 준다)
    if len(shown_list) == 1:
        return select_apply_target(shown_list[0]["help_request_id"], all_list, available_list)

    # 0건: 없는 대상을 고르지 않고 지원할 수 있는 품앗이를 보여준다
    if not shown_list:
        result = apply_list_response(available_list, None)
        return {**result, "response": "방금 찾은 조건에 맞는 품앗이는 없어요.\n" + result["response"]}

    # 여러 건: 임의로 고르지 않고, 보여준 번호 그대로 어느 것인지 묻는다
    lines = ["방금 보여드린 품앗이 중 어느 것에 지원하시겠어요? 번호나 이름으로 말씀해 주세요."]
    lines.extend(pumasi_item_line(i, item) for i, item in enumerate(shown_list, 1))
    return {
        "pumasi_help_request_list": shown_list,
        "response": "\n".join(lines),
        "action": "PUMASI_APPLY_LIST"
    }

def apply_from_shown_list(shown_list: list[dict], all_list: list[dict], available_list: list[dict]) -> dict:  # [AI 추가] 261012
    """직전에 보여준 목록/검색 결과에 대고 대상 없이 지원하겠다고 함."""
    # 1건: 그 품앗이가 대상 (모집 완료 등 지원할 수 없으면 select_apply_target 이 알려 준다)
    if len(shown_list) == 1:
        return select_apply_target(shown_list[0]["help_request_id"], all_list, available_list)

    # 0건: 없는 대상을 고르지 않고 지원할 수 있는 품앗이를 보여준다
    if not shown_list:
        result = apply_list_response(available_list, None)
        return {**result, "response": "방금 찾은 조건에 맞는 품앗이는 없어요.\n" + result["response"]}

    # 여러 건: 임의로 고르지 않고, 보여준 번호 그대로 어느 것인지 묻는다
    lines = ["방금 보여드린 품앗이 중 어느 것에 지원하시겠어요? 번호나 이름으로 말씀해 주세요."]
    lines.extend(pumasi_item_line(i, item) for i, item in enumerate(shown_list, 1))
    return {
        "pumasi_help_request_list": shown_list,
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
        # [AI 추가] 261012 같은 시간대라 둘 다 할 수는 없다. 둘 다 하겠다거나 어느 쪽인지 알 수 없으면 다시 묻는다
        "both": "두 품앗이에 모두 참여하겠다고 한다. 예: 둘 다 갈게, 둘 다 할게, 두 개 다 할래, 전부 할게",
        "unclear": "어느 쪽을 고르는지 알 수 없다. 예: 모르겠어, 글쎄, 뭐가 좋을까, 둘 다 별로야",
        # [AI 추가] 261012 같은 시간대라 둘 다 할 수는 없다. 둘 다 하겠다거나 어느 쪽인지 알 수 없으면 다시 묻는다
        "both": "두 품앗이에 모두 참여하겠다고 한다. 예: 둘 다 갈게, 둘 다 할게, 두 개 다 할래, 전부 할게",
        "unclear": "어느 쪽을 고르는지 알 수 없다. 예: 모르겠어, 글쎄, 뭐가 좋을까, 둘 다 별로야",
    },
)

PUMASI_CONFLICT_SELECT_RE = _fast_words(
    *PUMASI_SELECT_COMMON_WORDS, "할게요", "할게", "할래요", "할래", "하겠습니다", "로할게", "참여할게", "갈게",
)
PUMASI_CONFLICT_KEEP_RE = re.compile(r"기존|원래|먼저지원|먼저한|하던|그대로|유지")
PUMASI_CONFLICT_CHANGE_RE = re.compile(r"새|지금고른|방금고른|바꿀|바꿔|변경|교체")
PUMASI_CONFLICT_UNSURE_RE = re.compile(r"안|말고|아니|싫|별로")  # "새 거 말고" 처럼 뒤집는 말이 있으면 Jev 로
PUMASI_CONFLICT_BOTH_RE = re.compile(r"둘다|둘모두|두개다|두개모두|둘이다|전부|모두")  # [AI 추가] 261012
PUMASI_CONFLICT_UNSURE_RE = re.compile(r"안|말고|아니|싫|별로")  # "새 거 말고" 처럼 뒤집는 말이 있으면 Jev 로
PUMASI_CONFLICT_BOTH_RE = re.compile(r"둘다|둘모두|두개다|두개모두|둘이다|전부|모두")  # [AI 추가] 261012

def parse_fast_conflict(text: str) -> Optional[str]:  # 분명한 답이면 "keep" / "change" / "both", 아니면 None
    order = parse_fast_order(text, PUMASI_CONFLICT_SELECT_RE)
    if order in (1, 2):
        return "keep" if order == 1 else "change"

    t = fast_text(text)
    if PUMASI_CONFLICT_UNSURE_RE.search(t):
        return None

    keep = bool(PUMASI_CONFLICT_KEEP_RE.search(t))
    change = bool(PUMASI_CONFLICT_CHANGE_RE.search(t))
    if PUMASI_CONFLICT_BOTH_RE.search(t) and not (keep or change):  # "둘 다 갈게" [AI 추가] 261012
        return "both"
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

        # 둘 다 하겠다 / 알 수 없음: 하나를 고를 때까지 같은 질문을 이어간다 [AI 추가] 261012
        if decision not in ("keep", "change"):
            reason = (
                "두 품앗이가 같은 시간대라 모두 참여할 수 없어요."
                if decision == "both"
                else "어느 품앗이로 할지 잘 모르겠어요."
            )
            return {
                "response": (
                    f"{reason}\n"
                    "기존 품앗이와 새 품앗이 중 하나를 골라 주세요.\n\n"
                    f"1. {conflict['task']} (기존)\n"
                    f"2. {selected['task']} (새로 고른 것)"
                ),
                "action": "pumasi_apply_conflict_confirm",
                "pumasi_apply_phase": "conflict_confirming",
                "pumasi_apply_confirm_conflict": None
            }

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
  사용자가 장소를 따로 말한 경우만 뽑는다. 할 일 이름에서 장소를 짐작하지 않는다.
  ("밭일 도와줄 사람" -> null, "고추밭에서 고추 딸 사람" -> "고추밭", "마을회관 앞에서" -> "마을회관 앞")

- task:
  도와줄 사람이 해야 할 일

- equipment:
  필요한 도구 또는 준비물
  필요 없다고 하면 "없음"
  준비물이 현장에 이미 있다는 뜻이면 "현장에 있음" ("장비는 거기 있을 거야", "도구는 밭에 다 있어")
  준비물이 현장에 이미 있다는 뜻이면 "현장에 있음" ("장비는 거기 있을 거야", "도구는 가 보면 다 있어")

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
  명절·장날·절기처럼 달력 정보가 있어야 알 수 있는 날("추석 전날", "다음 장날 전쯤")은 추측하지 말고 null로 둔다.
  명절·장날·절기처럼 달력 정보가 있어야 알 수 있는 날("추석 전날", "다음 장날 전쯤")은 추측하지 말고 null로 둔다.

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
        # [AI 추가] 261012 망설이는 말이 reject(모집 삭제)나 modify(GPT 호출)로 갈리던 문제 -> 요약을 다시 보여주고 사용자가 정하게 한다
        "hold": "아직 정하지 않았거나 잠깐 멈춘다. 등록·취소·수정 어느 쪽인지 분명하지 않다. 예: 잠깐, 응 아니 잠깐, 생각 좀 해볼게, 음, 다시 한번 볼게",
        # [AI 추가] 261012 상관없는 말이 등록(confirm)으로 분류돼 모집이 올라가던 문제
        "other": (
            "이 모집을 등록할지와 상관없는 다른 품앗이 요청이다. "
            "예: 품앗이 결과 알려줄게, 누가 왔는지 알려줄게, 품앗이 목록 보여줘, 다른 품앗이 지원할래, 지원한 거 취소할래"
        ),
    },
)

# 모집 시작 발화에 모집 정보(slot)가 있는지 [AI 추가] 261012
# 이 노드에 왔다면 의도는 이미 PUMASI_REQUEST 로 정해졌다. 그래서 '모집해줘' 같은 서술어는 따로 알아들을 필요가 없고,
# 서술어 앞에 일반 명사(품앗이·사람·일손…)만 있으면 날짜·장소·할 일·인원 같은 값이 없는 것이다 -> GPT 추출을 건너뛴다.
# 모르는 말이 하나라도 남으면(고추, 밭일, 청소, 내일, 두 명…) 값일 수 있으므로 기존대로 GPT 로 뽑는다.
PUMASI_REQUEST_GENERIC_RE = _fast_words("품앗이", "사람", "일손", "도우미", "도와줄", "도울", "하나", "좀")
# 모집하다·구하다·찾다·등록하다·올리다·부르다·요청하다 + 짧은 맺음말 ("모집해줘", "구해야겠어", "등록할래요")
PUMASI_REQUEST_PREDICATE_RE = re.compile(
    r"(?:모집|구해|구하|구합|구할|찾아|등록|올려|불러|요청)(?:[가-힣]{0,6}?(?:줘|요|래|게|자|어|다|까|해))?"
)

def has_request_slot_cue(text: str) -> bool:
    """모집 시작 발화에 날짜·장소·할 일·장비·인원·마감 후보가 될 말이 있으면 True."""
    rest = PUMASI_REQUEST_GENERIC_RE.sub("", fast_text(text))
    if PUMASI_FILTER_CUE_RE.search(rest):  # 날짜·시간대·장소 표현이 서술어에 붙어 있는 경우 ("모집해줘내일")
        return True
    return not PUMASI_REQUEST_PREDICATE_RE.fullmatch(rest)


# # 모집 정보 답변: Python 으로 정해지는 값 # # [AI 추가] 261012
# 지금 묻는 항목(expected_field)에 대한 답이 명백한 값 + 맺음말뿐이면 GPT 없이 값을 정한다.
# 값 말고 다른 말이 남거나(장소·할 일·부정·'쯤' 같은 애매한 말) 값이 둘 이상이면 None -> Jev/GPT 로 넘긴다.
REQUEST_FIELD_LABELS = {  # 안내 문장용 (조사 포함)
    "work_date": "날짜가", "time_slot": "시간이", "place": "장소가", "task": "할 일이",
    "equipment": "준비물이", "headcount": "모집 인원이", "apply_deadline_at": "모집 마감이",
}
REQUEST_DEFER_VALUES = {"place": "미정"}  # 나중에 알려주겠다고 하면 이 값으로 두고 넘어가는 항목 (나머지는 지금 정해야 한다)

REQUEST_TIME_SLOTS = {"하루종일": "ALL_DAY", "종일": "ALL_DAY", "오전": "MORNING", "아침": "MORNING", "오후": "AFTERNOON"}
REQUEST_TIME_SLOT_RE = re.compile("|".join(sorted(REQUEST_TIME_SLOTS, key=len, reverse=True)))
REQUEST_RELATIVE_DAYS = {"그제": -2, "어제": -1, "오늘": 0, "내일": 1, "모레": 2, "글피": 3}
WEEKDAY_INDEX = {d: i for i, d in enumerate("월화수목금토일")}
REQUEST_DATE_RE = re.compile(
    r"(?P<iy>\d{4})[-./](?P<im>\d{1,2})[-./](?P<id>\d{1,2})"
    r"|(?:(?P<y>\d{4})년)?(?P<m>\d{1,2})월(?P<d>\d{1,2})일"
    r"|(?P<sm>\d{1,2})/(?P<sd>\d{1,2})"
    r"|(?P<rel>" + "|".join(REQUEST_RELATIVE_DAYS) + r")"
    r"|(?P<week>이번주|다음주|담주)?(?P<wd>[월화수목금토일])요일"
)
# "오후 6시", "저녁 6시 30분", "18시", "18:00". 오전/오후 없이 12시 이하면 애매하므로 GPT 로 넘긴다
REQUEST_TIME_RE = re.compile(
    r"(?P<mer>오전|오후|아침|낮|저녁|밤)?(?P<h>\d{1,2})(?:시(?:(?P<mi>\d{1,2})분|(?P<half>반))?|:(?P<cm>\d{2}))"
)
KOREAN_COUNT_UNITS = {"한": 1, "하나": 1, "두": 2, "둘": 2, "세": 3, "셋": 3, "석": 3, "네": 4, "넷": 4,
                      "다섯": 5, "여섯": 6, "일곱": 7, "여덟": 8, "아홉": 9}
KOREAN_COUNT_TENS = {"열": 10, "스무": 20, "스물": 20}
REQUEST_HEADCOUNT_RE = re.compile(
    r"(?P<n>\d{1,3})(?P<u1>명|사람|분)?"
    r"|(?P<k>(?:열|스무|스물)?(?:" + "|".join(sorted(KOREAN_COUNT_UNITS, key=len, reverse=True)) + r")|열|스무|스물)"
    r"(?P<u2>명|사람|분)?"
)
# 준비물이 없다는 답 ("없어", "필요 없어", "준비물은 따로 없어", "안 해도 돼")
REQUEST_EQUIPMENT_NONE_RE = re.compile(
    r"(?:(?:준비물|도구|장비|그런거|따로|딱히|별로|아무것도)(?:은|는|도|이|가)?)*(?:필요)?(?:없|안해도|안챙겨도|안가져와도)[가-힣]{0,4}"
)
# 값 뒤에 붙는 조사와 맺음말 ("10월 20일이요", "오전에 해줘", "2명 정도", "18일까지 받을게")
REQUEST_ANSWER_TAIL_RE = re.compile(
    r"(?:은|는|이|가|을|를|에|로|으로|만|정도|까지|부터)?"
    r"(?:(?:이|이에|에|예)?요|입니다|이야|야|(?:해|하|할|합|받|부탁|와|도와|필요|모집|구해|있|바꿔|바꾸|변경)[가-힣]{0,4})?"
)
REQUEST_NEGATION_RE = re.compile(r"안|말|아니|못|않|싫|지마")

# 품앗이는 날짜(내일 이후) + 오전/오후/종일 로만 모집한다. "지금 바로 와줘" 같은 즉시 출동은 이 틀로 바꿀 수 없다 [AI 추가] 261012
REQUEST_IMMEDIATE_RE = re.compile(r"지금|당장|즉시|곧바로|바로와|바로오")
IMMEDIATE_REQUEST_NOTICE = "품앗이는 지금 바로 오는 방식으로는 모집할 수 없어요. 내일 이후 날짜와 오전·오후·종일 중에서 정해 주세요."

def is_immediate_request(text: str) -> bool:
    return bool(REQUEST_IMMEDIATE_RE.search(fast_text(text)))

def answer_text(text: str) -> str:  # 공백·문장부호를 빼되 날짜·시각에 쓰는 - . / : 는 남긴다
    return re.sub(r"[^0-9A-Za-z가-힣\-./:]", "", text or "")

def infer_year(month: int, day: int, today) -> Optional[datetime]:
    """연도 없이 말한 날짜. 한 달 넘게 지난 날짜면 내년으로 본다 (12월에 '1월 5일'). 없는 날짜면 None."""
    for year in (today.year, today.year + 1):
        try:
            candidate = datetime(year, month, day).date()
        except ValueError:
            return None
        if (today - candidate).days <= 31:
            return candidate
    return candidate

def take_request_date(t: str):
    """t 에 날짜가 딱 하나 있으면 (날짜 또는 None(없는 날짜), 그 날짜를 지운 나머지, 원래 표현). 없거나 여럿이면 None."""
    matches = list(REQUEST_DATE_RE.finditer(t))
    if len(matches) != 1:
        return None
    m = matches[0]
    today = now_kst().date()
    rest = t[:m.start()] + t[m.end():]

    try:
        if m.group("iy"):
            day = datetime(int(m.group("iy")), int(m.group("im")), int(m.group("id"))).date()
        elif m.group("m"):
            day = (datetime(int(m.group("y")), int(m.group("m")), int(m.group("d"))).date() if m.group("y")
                   else infer_year(int(m.group("m")), int(m.group("d")), today))
        elif m.group("sm"):
            day = infer_year(int(m.group("sm")), int(m.group("sd")), today)
        elif m.group("rel"):
            day = today + timedelta(days=REQUEST_RELATIVE_DAYS[m.group("rel")])
        else:  # 요일: '이번 주/다음 주'는 월요일부터 일요일까지, 그냥 '화요일'은 오늘 뒤 가장 가까운 그 요일
            index = WEEKDAY_INDEX[m.group("wd")]
            if m.group("week"):
                monday = today - timedelta(days=today.weekday()) + timedelta(days=0 if m.group("week") == "이번주" else 7)
                day = monday + timedelta(days=index)
            else:
                day = today + timedelta(days=(index - today.weekday() - 1) % 7 + 1)
    except ValueError:
        day = None

    said = f"{m.group('m')}월 {m.group('d')}일" if m.group("m") else m.group(0)  # 안내 문장용 ("2월 30일")
    return day, rest, said

def take_request_time(t: str):  # (시, 분, 나머지) 또는 None
    matches = list(REQUEST_TIME_RE.finditer(t))
    if len(matches) != 1:
        return None
    m = matches[0]
    hour = int(m.group("h"))
    minute = int(m.group("mi") or m.group("cm") or (30 if m.group("half") else 0))
    if m.group("mer") in ("오후", "저녁", "밤", "낮") and hour < 12:
        hour = hour if (m.group("mer") == "낮" and hour >= 11) else hour + 12
    elif not m.group("mer") and hour <= 12:
        return None  # 오전/오후를 말하지 않은 "6시" 는 애매하다
    if not (0 <= hour <= 23 and 0 <= minute <= 59):
        return None
    return hour, minute, t[:m.start()] + t[m.end():]

def take_request_time_slot(t: str):  # ({"time_slot": ...}, 나머지) 또는 None
    matches = list(REQUEST_TIME_SLOT_RE.finditer(t))
    codes = {REQUEST_TIME_SLOTS[m.group(0)] for m in matches}
    if len(codes) != 1:
        return None
    code = codes.pop()
    rest = REQUEST_TIME_SLOT_RE.sub("", t)
    return {"time_slot": {"code": code, "label": TIME_SLOT_LABELS[code]}}, rest

def take_request_headcount(t: str, expected: bool):  # ({"headcount": n}, 나머지) 또는 None
    matches = list(REQUEST_HEADCOUNT_RE.finditer(t))
    with_unit = [m for m in matches if m.group("u1") or m.group("u2")]
    # 묻는 중이 아니면 '명/사람'이 붙은 것만 인원으로 본다. 묻는 중이면 "둘이요", "3" 도 인원이다
    candidates = with_unit if (with_unit or not expected) else matches
    if len(candidates) != 1:
        return None
    m = candidates[0]

    if m.group("n"):
        count = int(m.group("n"))
    else:
        word = m.group("k")
        tens = next((v for k, v in KOREAN_COUNT_TENS.items() if word.startswith(k)), 0)
        unit_word = word[len(next((k for k in KOREAN_COUNT_TENS if word.startswith(k)), "")):]
        count = tens + KOREAN_COUNT_UNITS.get(unit_word, 0)

    if count < 1:
        return None
    return {"headcount": count}, t[:m.start()] + t[m.end():]

def parse_request_answer(text: str, expected_field: str) -> Optional[tuple[dict, Optional[str]]]:
    """묻는 항목에 대한 명백한 답이면 (정한 값, 안내 문장), 아니면 None (그때만 Jev/GPT)."""
    t = answer_text(text)

    if expected_field == "equipment":
        return ({"equipment": "없음"}, None) if REQUEST_EQUIPMENT_NONE_RE.fullmatch(fast_text(text)) else None

    values, notice = {}, None

    if expected_field in ("work_date", "apply_deadline_at"):
        found = take_request_date(t)
        if found is None:
            return None
        day, t, said = found

        if day is None:
            notice = f"{said}은 없는 날짜예요."
        elif expected_field == "work_date":
            values["work_date"] = day.isoformat()
        else:
            time_found = take_request_time(t)
            hour, minute = (23, 59) if time_found is None else time_found[:2]  # 시각을 말하지 않으면 그날 끝까지
            if time_found is not None:
                t = time_found[2]
            elif REQUEST_TIME_RE.search(t):  # "6시" 처럼 오전/오후가 애매한 시각
                return None
            values["apply_deadline_at"] = datetime(day.year, day.month, day.day, hour, minute, tzinfo=KST).isoformat()
    elif expected_field == "time_slot":
        found = take_request_time_slot(t)
        if found is None:
            return None
        values, t = found
    elif expected_field == "headcount":
        found = take_request_headcount(t, expected=True)
        if found is None:
            return None
        values, t = found
    else:
        return None  # 장소·할 일은 자유로운 말이라 GPT 로 뽑는다

    # 함께 말한 시간대·인원 ("내일 오전", "10월 20일 두 명")
    if expected_field not in ("time_slot", "apply_deadline_at") and (found := take_request_time_slot(t)):
        values.update(found[0])
        t = found[1]
    if expected_field != "headcount" and (found := take_request_headcount(t, expected=False)):
        values.update(found[0])
        t = found[1]

    rest = re.sub(r"[\-./:]", "", t)
    if REQUEST_NEGATION_RE.search(rest) or not REQUEST_ANSWER_TAIL_RE.fullmatch(rest):
        return None
    return values, notice

def check_request_values(request: dict) -> tuple[dict, Optional[str]]:
    """Python 이든 GPT 든 뽑은 값을 저장하기 전에 확인한다. 백엔드가 받지 않는 값은 비우고 이유를 알려 준다. [AI 수정] 261012
    - 작업 날짜: 실제 있는 날짜이고 내일 이후 (백엔드 규칙)
    - 모집 마감: 날짜·시각으로 읽히고, 아직 지나지 않았고, 작업 날짜보다 늦지 않음
    - 모집 인원: 1명 이상"""
    request = dict(request)
    notices = []
    today = now_kst().date().isoformat()

    if request.get("work_date"):
        raw = str(request["work_date"])
        work_date = valid_day(raw)
        if work_date is None:
            m = re.match(r"\d{4}-(\d{1,2})-(\d{1,2})", raw)
            notices.append(f"{int(m.group(1))}월 {int(m.group(2))}일은 없는 날짜예요." if m else "날짜를 알아듣지 못했어요.")
        elif work_date < today:
            notices.append(f"{korean_day(work_date)}은 이미 지난 날짜예요. 작업 날짜는 내일 이후로 정해 주세요.")
        elif work_date == today:
            notices.append("오늘 바로 하는 품앗이는 모집할 수 없어요. 작업 날짜는 내일 이후로 정해 주세요.")

        if work_date is None or work_date <= today:
            request.pop("work_date")
        else:
            request["work_date"] = work_date

    if request.get("apply_deadline_at"):
        try:
            deadline = datetime.fromisoformat(str(request["apply_deadline_at"]))
        except ValueError:
            deadline = None
        if deadline is not None:
            deadline = (deadline if deadline.tzinfo else deadline.replace(tzinfo=KST)).astimezone(KST)

        if deadline is None:
            request.pop("apply_deadline_at")
            notices.append("모집 마감을 알아듣지 못했어요. 몇 월 며칠까지인지 말씀해 주세요.")
        elif deadline <= now_kst():
            request.pop("apply_deadline_at")
            notices.append(f"{describe_deadline(deadline.isoformat())}는 이미 지난 때예요.")
        elif request.get("work_date") and deadline.date().isoformat() > request["work_date"]:
            request.pop("apply_deadline_at")
            notices.append(
                f"모집 마감({describe_deadline(deadline.isoformat())})이 작업 날짜({korean_day(request['work_date'])})보다 늦어요. "
                "작업 날짜 전으로 정해 주세요."
            )

    if "headcount" in request and not (isinstance(request["headcount"], int) and request["headcount"] >= 1):
        request.pop("headcount")
        notices.append("모집 인원은 1명 이상으로 말씀해 주세요.")

    return request, " ".join(notices) or None

# 묻는 항목에 대한 답의 성격 (Jev). 값 자체는 Python 또는 GPT 가 뽑는다 [AI 추가] 261012
PUMASI_SLOT_ANSWER_CHOICE = Choice(
    instructions=(
        "품앗이 모집 글을 만드는 중에 키오스크가 expected_field 항목을 물었고, user_message 는 그에 대한 어르신의 답이다. "
        "항목: work_date=작업 날짜, time_slot=오전·오후·종일, place=장소, task=할 일, equipment=준비물, "
        "headcount=모집 인원, apply_deadline_at=지원 마감. 답이 어떤 성격인지 하나만 고른다."
    ),
    criteria={
        "VALUE": (
            "모집 정보를 말한다 (물은 항목의 값이거나 다른 모집 항목의 값). 날짜·시간·장소·할 일·인원·준비물 등. "
            "준비물을 물었을 때 '필요 없어', '없어', '안 해도 돼'처럼 준비물이 없다는 답도 VALUE 다. "
            "예: 모레쯤, 우리 밭으로 와줘, 장비는 거기 있을 거야, 두 명 더 불러줘, 다음 장날 전쯤"
        ),
        "DEFER": "물은 항목을 지금은 정하지 못했고 나중에 정하거나 알려주겠다. 예: 주소는 나중에 알려줄게, 아직 안 정했어, 그건 이따가 말할게",
        "STOP": "모집 등록 자체를 그만둔다. 예: 아 됐다 필요없겠다, 그만할래, 모집 안 해도 되겠다, 그냥 안 할래",
        "OTHER": (
            "물은 항목의 값도 다른 모집 정보도 없는 말. 확인·재촉·되묻기, 모집이 아닌 다른 품앗이 요청 등. "
            "예: 그대로 등록해, 응, 알아서 해줘, 뭐라고?, 빨리 올려줘, 품앗이 결과 알려줄게, 누가 왔는지 알려줄게, 품앗이 목록 보여줘"
        ),
    },
)

def collecting_result(request: dict, notice: Optional[str] = None) -> dict:  # 모은 값을 확인하고 다음 항목을 묻는 단계로
    request, invalid_notice = check_request_values(request)
    return {
        "pumasi_request_state": request,
        "pumasi_request_notice": " ".join(n for n in (notice, invalid_notice) if n) or None,
        "action": "PUMASI_REQUEST_COLLECTING"
    }

# 모집 시작 발화에 모집 정보(slot)가 있는지 [AI 추가] 261012
# 이 노드에 왔다면 의도는 이미 PUMASI_REQUEST 로 정해졌다. 그래서 '모집해줘' 같은 서술어는 따로 알아들을 필요가 없고,
# 서술어 앞에 일반 명사(품앗이·사람·일손…)만 있으면 날짜·장소·할 일·인원 같은 값이 없는 것이다 -> GPT 추출을 건너뛴다.
# 모르는 말이 하나라도 남으면(고추, 밭일, 청소, 내일, 두 명…) 값일 수 있으므로 기존대로 GPT 로 뽑는다.
PUMASI_REQUEST_GENERIC_RE = _fast_words("품앗이", "사람", "일손", "도우미", "도와줄", "도울", "하나", "좀")
# 모집하다·구하다·찾다·등록하다·올리다·부르다·요청하다 + 짧은 맺음말 ("모집해줘", "구해야겠어", "등록할래요")
PUMASI_REQUEST_PREDICATE_RE = re.compile(
    r"(?:모집|구해|구하|구합|구할|찾아|등록|올려|불러|요청)(?:[가-힣]{0,6}?(?:줘|요|래|게|자|어|다|까|해))?"
)

def has_request_slot_cue(text: str) -> bool:
    """모집 시작 발화에 날짜·장소·할 일·장비·인원·마감 후보가 될 말이 있으면 True."""
    rest = PUMASI_REQUEST_GENERIC_RE.sub("", fast_text(text))
    if PUMASI_FILTER_CUE_RE.search(rest):  # 날짜·시간대·장소 표현이 서술어에 붙어 있는 경우 ("모집해줘내일")
        return True
    return not PUMASI_REQUEST_PREDICATE_RE.fullmatch(rest)


# # 모집 정보 답변: Python 으로 정해지는 값 # # [AI 추가] 261012
# 지금 묻는 항목(expected_field)에 대한 답이 명백한 값 + 맺음말뿐이면 GPT 없이 값을 정한다.
# 값 말고 다른 말이 남거나(장소·할 일·부정·'쯤' 같은 애매한 말) 값이 둘 이상이면 None -> Jev/GPT 로 넘긴다.
REQUEST_FIELD_LABELS = {  # 안내 문장용 (조사 포함)
    "work_date": "날짜가", "time_slot": "시간이", "place": "장소가", "task": "할 일이",
    "equipment": "준비물이", "headcount": "모집 인원이", "apply_deadline_at": "모집 마감이",
}
REQUEST_DEFER_VALUES = {"place": "미정"}  # 나중에 알려주겠다고 하면 이 값으로 두고 넘어가는 항목 (나머지는 지금 정해야 한다)

REQUEST_TIME_SLOTS = {"하루종일": "ALL_DAY", "종일": "ALL_DAY", "오전": "MORNING", "아침": "MORNING", "오후": "AFTERNOON"}
REQUEST_TIME_SLOT_RE = re.compile("|".join(sorted(REQUEST_TIME_SLOTS, key=len, reverse=True)))
REQUEST_RELATIVE_DAYS = {"그제": -2, "어제": -1, "오늘": 0, "내일": 1, "모레": 2, "글피": 3}
WEEKDAY_INDEX = {d: i for i, d in enumerate("월화수목금토일")}
REQUEST_DATE_RE = re.compile(
    r"(?P<iy>\d{4})[-./](?P<im>\d{1,2})[-./](?P<id>\d{1,2})"
    r"|(?:(?P<y>\d{4})년)?(?P<m>\d{1,2})월(?P<d>\d{1,2})일"
    r"|(?P<sm>\d{1,2})/(?P<sd>\d{1,2})"
    r"|(?P<rel>" + "|".join(REQUEST_RELATIVE_DAYS) + r")"
    r"|(?P<week>이번주|다음주|담주)?(?P<wd>[월화수목금토일])요일"
)
# "오후 6시", "저녁 6시 30분", "18시", "18:00". 오전/오후 없이 12시 이하면 애매하므로 GPT 로 넘긴다
REQUEST_TIME_RE = re.compile(
    r"(?P<mer>오전|오후|아침|낮|저녁|밤)?(?P<h>\d{1,2})(?:시(?:(?P<mi>\d{1,2})분|(?P<half>반))?|:(?P<cm>\d{2}))"
)
KOREAN_COUNT_UNITS = {"한": 1, "하나": 1, "두": 2, "둘": 2, "세": 3, "셋": 3, "석": 3, "네": 4, "넷": 4,
                      "다섯": 5, "여섯": 6, "일곱": 7, "여덟": 8, "아홉": 9}
KOREAN_COUNT_TENS = {"열": 10, "스무": 20, "스물": 20}
REQUEST_HEADCOUNT_RE = re.compile(
    r"(?P<n>\d{1,3})(?P<u1>명|사람|분)?"
    r"|(?P<k>(?:열|스무|스물)?(?:" + "|".join(sorted(KOREAN_COUNT_UNITS, key=len, reverse=True)) + r")|열|스무|스물)"
    r"(?P<u2>명|사람|분)?"
)
# 준비물이 없다는 답 ("없어", "필요 없어", "준비물은 따로 없어", "안 해도 돼")
REQUEST_EQUIPMENT_NONE_RE = re.compile(
    r"(?:(?:준비물|도구|장비|그런거|따로|딱히|별로|아무것도)(?:은|는|도|이|가)?)*(?:필요)?(?:없|안해도|안챙겨도|안가져와도)[가-힣]{0,4}"
)
# 값 뒤에 붙는 조사와 맺음말 ("10월 20일이요", "오전에 해줘", "2명 정도", "18일까지 받을게")
REQUEST_ANSWER_TAIL_RE = re.compile(
    r"(?:은|는|이|가|을|를|에|로|으로|만|정도|까지|부터)?"
    r"(?:(?:이|이에|에|예)?요|입니다|이야|야|(?:해|하|할|합|받|부탁|와|도와|필요|모집|구해|있|바꿔|바꾸|변경)[가-힣]{0,4})?"
)
REQUEST_NEGATION_RE = re.compile(r"안|말|아니|못|않|싫|지마")

# 품앗이는 날짜(내일 이후) + 오전/오후/종일 로만 모집한다. "지금 바로 와줘" 같은 즉시 출동은 이 틀로 바꿀 수 없다 [AI 추가] 261012
REQUEST_IMMEDIATE_RE = re.compile(r"지금|당장|즉시|곧바로|바로와|바로오")
IMMEDIATE_REQUEST_NOTICE = "품앗이는 지금 바로 오는 방식으로는 모집할 수 없어요. 내일 이후 날짜와 오전·오후·종일 중에서 정해 주세요."

def is_immediate_request(text: str) -> bool:
    return bool(REQUEST_IMMEDIATE_RE.search(fast_text(text)))

def answer_text(text: str) -> str:  # 공백·문장부호를 빼되 날짜·시각에 쓰는 - . / : 는 남긴다
    return re.sub(r"[^0-9A-Za-z가-힣\-./:]", "", text or "")

def infer_year(month: int, day: int, today) -> Optional[datetime]:
    """연도 없이 말한 날짜. 한 달 넘게 지난 날짜면 내년으로 본다 (12월에 '1월 5일'). 없는 날짜면 None."""
    for year in (today.year, today.year + 1):
        try:
            candidate = datetime(year, month, day).date()
        except ValueError:
            return None
        if (today - candidate).days <= 31:
            return candidate
    return candidate

def take_request_date(t: str):
    """t 에 날짜가 딱 하나 있으면 (날짜 또는 None(없는 날짜), 그 날짜를 지운 나머지, 원래 표현). 없거나 여럿이면 None."""
    matches = list(REQUEST_DATE_RE.finditer(t))
    if len(matches) != 1:
        return None
    m = matches[0]
    today = now_kst().date()
    rest = t[:m.start()] + t[m.end():]

    try:
        if m.group("iy"):
            day = datetime(int(m.group("iy")), int(m.group("im")), int(m.group("id"))).date()
        elif m.group("m"):
            day = (datetime(int(m.group("y")), int(m.group("m")), int(m.group("d"))).date() if m.group("y")
                   else infer_year(int(m.group("m")), int(m.group("d")), today))
        elif m.group("sm"):
            day = infer_year(int(m.group("sm")), int(m.group("sd")), today)
        elif m.group("rel"):
            day = today + timedelta(days=REQUEST_RELATIVE_DAYS[m.group("rel")])
        else:  # 요일: '이번 주/다음 주'는 월요일부터 일요일까지, 그냥 '화요일'은 오늘 뒤 가장 가까운 그 요일
            index = WEEKDAY_INDEX[m.group("wd")]
            if m.group("week"):
                monday = today - timedelta(days=today.weekday()) + timedelta(days=0 if m.group("week") == "이번주" else 7)
                day = monday + timedelta(days=index)
            else:
                day = today + timedelta(days=(index - today.weekday() - 1) % 7 + 1)
    except ValueError:
        day = None

    said = f"{m.group('m')}월 {m.group('d')}일" if m.group("m") else m.group(0)  # 안내 문장용 ("2월 30일")
    return day, rest, said

def take_request_time(t: str):  # (시, 분, 나머지) 또는 None
    matches = list(REQUEST_TIME_RE.finditer(t))
    if len(matches) != 1:
        return None
    m = matches[0]
    hour = int(m.group("h"))
    minute = int(m.group("mi") or m.group("cm") or (30 if m.group("half") else 0))
    if m.group("mer") in ("오후", "저녁", "밤", "낮") and hour < 12:
        hour = hour if (m.group("mer") == "낮" and hour >= 11) else hour + 12
    elif not m.group("mer") and hour <= 12:
        return None  # 오전/오후를 말하지 않은 "6시" 는 애매하다
    if not (0 <= hour <= 23 and 0 <= minute <= 59):
        return None
    return hour, minute, t[:m.start()] + t[m.end():]

def take_request_time_slot(t: str):  # ({"time_slot": ...}, 나머지) 또는 None
    matches = list(REQUEST_TIME_SLOT_RE.finditer(t))
    codes = {REQUEST_TIME_SLOTS[m.group(0)] for m in matches}
    if len(codes) != 1:
        return None
    code = codes.pop()
    rest = REQUEST_TIME_SLOT_RE.sub("", t)
    return {"time_slot": {"code": code, "label": TIME_SLOT_LABELS[code]}}, rest

def take_request_headcount(t: str, expected: bool):  # ({"headcount": n}, 나머지) 또는 None
    matches = list(REQUEST_HEADCOUNT_RE.finditer(t))
    with_unit = [m for m in matches if m.group("u1") or m.group("u2")]
    # 묻는 중이 아니면 '명/사람'이 붙은 것만 인원으로 본다. 묻는 중이면 "둘이요", "3" 도 인원이다
    candidates = with_unit if (with_unit or not expected) else matches
    if len(candidates) != 1:
        return None
    m = candidates[0]

    if m.group("n"):
        count = int(m.group("n"))
    else:
        word = m.group("k")
        tens = next((v for k, v in KOREAN_COUNT_TENS.items() if word.startswith(k)), 0)
        unit_word = word[len(next((k for k in KOREAN_COUNT_TENS if word.startswith(k)), "")):]
        count = tens + KOREAN_COUNT_UNITS.get(unit_word, 0)

    if count < 1:
        return None
    return {"headcount": count}, t[:m.start()] + t[m.end():]

def parse_request_answer(text: str, expected_field: str) -> Optional[tuple[dict, Optional[str]]]:
    """묻는 항목에 대한 명백한 답이면 (정한 값, 안내 문장), 아니면 None (그때만 Jev/GPT)."""
    t = answer_text(text)

    if expected_field == "equipment":
        return ({"equipment": "없음"}, None) if REQUEST_EQUIPMENT_NONE_RE.fullmatch(fast_text(text)) else None

    values, notice = {}, None

    if expected_field in ("work_date", "apply_deadline_at"):
        found = take_request_date(t)
        if found is None:
            return None
        day, t, said = found

        if day is None:
            notice = f"{said}은 없는 날짜예요."
        elif expected_field == "work_date":
            values["work_date"] = day.isoformat()
        else:
            time_found = take_request_time(t)
            hour, minute = (23, 59) if time_found is None else time_found[:2]  # 시각을 말하지 않으면 그날 끝까지
            if time_found is not None:
                t = time_found[2]
            elif REQUEST_TIME_RE.search(t):  # "6시" 처럼 오전/오후가 애매한 시각
                return None
            values["apply_deadline_at"] = datetime(day.year, day.month, day.day, hour, minute, tzinfo=KST).isoformat()
    elif expected_field == "time_slot":
        found = take_request_time_slot(t)
        if found is None:
            return None
        values, t = found
    elif expected_field == "headcount":
        found = take_request_headcount(t, expected=True)
        if found is None:
            return None
        values, t = found
    else:
        return None  # 장소·할 일은 자유로운 말이라 GPT 로 뽑는다

    # 함께 말한 시간대·인원 ("내일 오전", "10월 20일 두 명")
    if expected_field not in ("time_slot", "apply_deadline_at") and (found := take_request_time_slot(t)):
        values.update(found[0])
        t = found[1]
    if expected_field != "headcount" and (found := take_request_headcount(t, expected=False)):
        values.update(found[0])
        t = found[1]

    rest = re.sub(r"[\-./:]", "", t)
    if REQUEST_NEGATION_RE.search(rest) or not REQUEST_ANSWER_TAIL_RE.fullmatch(rest):
        return None
    return values, notice

def check_request_values(request: dict) -> tuple[dict, Optional[str]]:
    """Python 이든 GPT 든 뽑은 값을 저장하기 전에 확인한다. 백엔드가 받지 않는 값은 비우고 이유를 알려 준다. [AI 수정] 261012
    - 작업 날짜: 실제 있는 날짜이고 내일 이후 (백엔드 규칙)
    - 모집 마감: 날짜·시각으로 읽히고, 아직 지나지 않았고, 작업 날짜보다 늦지 않음
    - 모집 인원: 1명 이상"""
    request = dict(request)
    notices = []
    today = now_kst().date().isoformat()

    if request.get("work_date"):
        raw = str(request["work_date"])
        work_date = valid_day(raw)
        if work_date is None:
            m = re.match(r"\d{4}-(\d{1,2})-(\d{1,2})", raw)
            notices.append(f"{int(m.group(1))}월 {int(m.group(2))}일은 없는 날짜예요." if m else "날짜를 알아듣지 못했어요.")
        elif work_date < today:
            notices.append(f"{korean_day(work_date)}은 이미 지난 날짜예요. 작업 날짜는 내일 이후로 정해 주세요.")
        elif work_date == today:
            notices.append("오늘 바로 하는 품앗이는 모집할 수 없어요. 작업 날짜는 내일 이후로 정해 주세요.")

        if work_date is None or work_date <= today:
            request.pop("work_date")
        else:
            request["work_date"] = work_date

    if request.get("apply_deadline_at"):
        try:
            deadline = datetime.fromisoformat(str(request["apply_deadline_at"]))
        except ValueError:
            deadline = None
        if deadline is not None:
            deadline = (deadline if deadline.tzinfo else deadline.replace(tzinfo=KST)).astimezone(KST)

        if deadline is None:
            request.pop("apply_deadline_at")
            notices.append("모집 마감을 알아듣지 못했어요. 몇 월 며칠까지인지 말씀해 주세요.")
        elif deadline <= now_kst():
            request.pop("apply_deadline_at")
            notices.append(f"{describe_deadline(deadline.isoformat())}는 이미 지난 때예요.")
        elif request.get("work_date") and deadline.date().isoformat() > request["work_date"]:
            request.pop("apply_deadline_at")
            notices.append(
                f"모집 마감({describe_deadline(deadline.isoformat())})이 작업 날짜({korean_day(request['work_date'])})보다 늦어요. "
                "작업 날짜 전으로 정해 주세요."
            )

    if "headcount" in request and not (isinstance(request["headcount"], int) and request["headcount"] >= 1):
        request.pop("headcount")
        notices.append("모집 인원은 1명 이상으로 말씀해 주세요.")

    return request, " ".join(notices) or None

# 묻는 항목에 대한 답의 성격 (Jev). 값 자체는 Python 또는 GPT 가 뽑는다 [AI 추가] 261012
PUMASI_SLOT_ANSWER_CHOICE = Choice(
    instructions=(
        "품앗이 모집 글을 만드는 중에 키오스크가 expected_field 항목을 물었고, user_message 는 그에 대한 어르신의 답이다. "
        "항목: work_date=작업 날짜, time_slot=오전·오후·종일, place=장소, task=할 일, equipment=준비물, "
        "headcount=모집 인원, apply_deadline_at=지원 마감. 답이 어떤 성격인지 하나만 고른다."
    ),
    criteria={
        "VALUE": (
            "모집 정보를 말한다 (물은 항목의 값이거나 다른 모집 항목의 값). 날짜·시간·장소·할 일·인원·준비물 등. "
            "준비물을 물었을 때 '필요 없어', '없어', '안 해도 돼'처럼 준비물이 없다는 답도 VALUE 다. "
            "예: 모레쯤, 우리 밭으로 와줘, 장비는 거기 있을 거야, 두 명 더 불러줘, 다음 장날 전쯤"
        ),
        "DEFER": "지금은 정하지 못했고 나중에 정하거나 알려주겠다. 예: 주소는 나중에 알려줄게, 아직 안 정했어, 그건 이따가 말할게",
        "STOP": "모집 등록 자체를 그만둔다. 예: 아 됐다 필요없겠다, 그만할래, 모집 안 해도 되겠다, 그냥 안 할래",
        "OTHER": (
            "물은 항목의 값도 다른 모집 정보도 없는 말. 확인·재촉·되묻기 등. "
            "예: 그대로 등록해, 응, 알아서 해줘, 뭐라고?, 빨리 올려줘"
        ),
    },
)

def collecting_result(request: dict, notice: Optional[str] = None) -> dict:  # 모은 값을 확인하고 다음 항목을 묻는 단계로
    request, invalid_notice = check_request_values(request)
    return {
        "pumasi_request_state": request,
        "pumasi_request_notice": " ".join(n for n in (notice, invalid_notice) if n) or None,
        "action": "PUMASI_REQUEST_COLLECTING"
    }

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
        "pumasi_confirm": None,
        "pumasi_request_notice": None
    }

    # 모집 요청 최종 확인 응답
    # [AI 수정] 261012 modify 는 확인 질문만 다시 보여주고 수정 내용을 반영하지 않던 문제 -> 아래 추출로 보낸다
    modifying = state.get("action") == "pumasi_confirm" and state.get("pumasi_confirm") == "modify"
    if state.get("action") == "pumasi_confirm" and not modifying:
        if state.get("pumasi_confirm") == "reject":
            return stopped

        # 망설임(hold): GPT 없이 요약을 다시 보여주고 등록·수정·그만두기를 사용자가 정하게 한다 [AI 추가] 261012
        # (pumasi_confirm 을 비우면 check_request -> confirm_pumasi_request 가 요약을 다시 보여주고 답을 기다린다)
        if state.get("pumasi_confirm") == "hold":
            return {
                "action": "pumasi_confirm",
                "pumasi_confirm": None,
                "pumasi_request_notice": "네, 천천히 확인해 보세요. 이대로 올릴지, 바꿀 곳이 있는지, 그만둘지 말씀해 주세요."
            }

        # 망설임(hold): GPT 없이 요약을 다시 보여주고 등록·수정·그만두기를 사용자가 정하게 한다 [AI 추가] 261012
        # (pumasi_confirm 을 비우면 check_request -> confirm_pumasi_request 가 요약을 다시 보여주고 답을 기다린다)
        if state.get("pumasi_confirm") == "hold":
            return {
                "action": "pumasi_confirm",
                "pumasi_confirm": None,
                "pumasi_request_notice": "네, 천천히 확인해 보세요. 이대로 올릴지, 바꿀 곳이 있는지, 그만둘지 말씀해 주세요."
            }

        return {
            "action": "pumasi_confirm"
        }

    current_request = state.get("pumasi_request_state") or {}

    # 현재 질문 중인 missing field
    missing_fields = state.get("pumasi_missing_fields", [])
    expected_field = missing_fields[0] if missing_fields else None

    collecting = state.get("action") == "PUMASI_REQUEST_COLLECTING"

    # 모집 시작 발화에 모집 정보가 하나도 없으면 GPT 없이 바로 빠진 항목을 묻는다 ("품앗이 사람 모집해줘") [AI 추가] 261012
    # 정보를 모으는 중(질문에 대한 답)에는 짧은 답도 값이므로 여기서 거르지 않는다
    if not collecting and not modifying and not has_request_slot_cue(text):
        print("[pumasi-fastpath] request start without slot (extraction skipped)")
        return collecting_result(current_request)

    # 항목을 묻는 중: 명백한 값은 Python -> 답의 성격은 Jev -> 값 추출이 필요할 때만 GPT [AI 추가] 261012
    if collecting and expected_field:
        # "지금 바로 와줘": 날짜·시간대로 바꿀 수 없는 요청은 오늘/오전 등으로 바꾸지 않고 다시 묻는다
        if expected_field in ("work_date", "time_slot") and is_immediate_request(text):
            return collecting_result(current_request, IMMEDIATE_REQUEST_NOTICE)

        fast = parse_request_answer(text, expected_field)
        if fast is not None:
            values, notice = fast
            print(f"[pumasi-fastpath] request answer {expected_field} -> {values}")
            return collecting_result({**current_request, **values}, notice)

        # 답의 성격은 pumasi_node 가 이미 봤다 [AI 수정] 261012 (노드를 따로 부를 때만 여기서 본다)
        disposition = state.get("pumasi_slot_answer") or classify_pumasi_choice(
            "slot_answer", PUMASI_SLOT_ANSWER_CHOICE, {"expected_field": expected_field, "user_message": text}
        )

        if disposition == "STOP":
            return stopped

        if disposition == "DEFER":
            if expected_field in REQUEST_DEFER_VALUES:  # 장소는 '미정'으로 두고 다음 항목으로
                value = REQUEST_DEFER_VALUES[expected_field]
                label = REQUEST_FIELD_LABELS[expected_field][:-1]
                return collecting_result({**current_request, expected_field: value}, f"{label}는 '{value}'으로 둘게요.")
            return collecting_result(current_request, f"모집 글을 올리려면 {REQUEST_FIELD_LABELS[expected_field]} 지금 필요해요.")

        if disposition == "OTHER":  # "그대로 등록해" 처럼 값이 없는 말: 빠진 항목을 다시 묻는다
            return collecting_result(current_request)

    # 최종 확인에서 고치겠다고 함: "두 명으로 해줘", "모레로 바꿔줘" 처럼 새 값 하나가 명백하면 Python 으로 [AI 추가] 261012
    # ("세 명 말고 두 명", "장소를 마을회관으로" 처럼 부정·자유로운 값이 섞이면 아래 GPT)
    if modifying:
        for field in ("work_date", "time_slot", "headcount", "apply_deadline_at"):
            if (fast := parse_request_answer(text, field)) is not None:
                values, notice = fast
                print(f"[pumasi-fastpath] modify {field} -> {values}")
                return {**collecting_result({**current_request, **values}, notice or "말씀하신 대로 바꿨어요."), "pumasi_confirm": None}

    if modifying:  # [AI 추가] 261012 최종 확인에서 고치겠다고 함: 바꾸려는 새 값만 뽑는다
        extraction_input = f"""
{today_line()}
사용자가 아래 모집 내용 중 일부를 바꾸려고 한다.
바꾸려는 항목의 새 값만 추출하고, 바꾸지 않는 항목은 null 로 둔다.
"A 말고 B" 이면 B 가 새 값이다. 바꿀 항목만 말하고 새 값을 말하지 않았으면 그 항목도 null 이다.

현재 모집 내용:
{json.dumps(current_request, ensure_ascii=False)}

사용자 응답:
{text}
"""
    else:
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

    # [AI 수정] 261012 모집 마감을 못 뽑으면 발화를 그대로 저장하던 모의 보정은 뺐다 (백엔드가 받지 않는 값이 저장됐다).
    # 마감은 Python 파서와 GPT 가 날짜·시각으로 정하고, 정하지 못하면 다시 묻는다.

    notice = None

    # "지금 바로 와줘": GPT 가 오늘/오전 등으로 바꿨어도 쓰지 않는다 (사용자가 날짜·시간대를 직접 말한 경우만 남긴다) [AI 추가] 261012
    if is_immediate_request(text):
        t = answer_text(text)
        if not REQUEST_DATE_RE.search(t):
            updated_request.pop("work_date", None)
            if current_request.get("work_date"):
                updated_request["work_date"] = current_request["work_date"]
        if not REQUEST_TIME_SLOT_RE.search(t):
            updated_request.pop("time_slot", None)
            if current_request.get("time_slot"):
                updated_request["time_slot"] = current_request["time_slot"]
        notice = IMMEDIATE_REQUEST_NOTICE

    # 날짜를 물었는데 날짜로 정하지 못함 (명절·장날처럼 달력이 있어야 아는 날 등) -> 추측하지 않고 다시 묻는다 [AI 추가] 261012
    elif expected_field == "work_date" and updated_request == current_request:
        notice = "몇 월 며칠인지 날짜로 말씀해 주세요."

    if modifying:  # 고친 내용으로 다시 확인받는다 (check_request -> 빠진 값이 없으면 confirm_pumasi_request 가 요약을 다시 보여준다)
        if notice is None:
            notice = (
                "말씀하신 대로 바꿨어요." if updated_request != current_request
                else "무엇을 어떻게 바꿀지 말씀해 주세요. 예: '두 명으로', '장소는 마을회관으로'"
            )
        return {**collecting_result(updated_request, notice), "pumasi_confirm": None}

    return collecting_result(updated_request, notice)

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
        (f"{notice}\n" if (notice := state.get("pumasi_request_notice")) else "") +  # [AI 추가] 261012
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
        "action": "pumasi_confirm",
        "pumasi_request_notice": None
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

    question = question_map.get(
        field,
        "품앗이 모집에 필요한 정보를 더 말씀해 주세요."
    )
    notice = state.get("pumasi_request_notice")  # 이번 답을 받지 못한 이유 등 ("작업 날짜는 내일 이후로 정해 주세요.") [AI 추가] 261012

    return {
        "response": f"{notice}\n{question}" if notice else question,
        "action": "PUMASI_REQUEST_COLLECTING",
        "pumasi_request_notice": None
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


# # 품앗이 결과 보고 # # [AI 추가] 261012
# 지금 단계에서는 결과 보고 화면(내 품앗이, E-10)으로 보내기만 한다.
# 보고할 품앗이 고르기·결과 저장(/help-requests/{id}/completion)·보고 가능 여부 판단은 화면이 한다.
def pumasi_result_report_node(state: AppState):
    if not state.get("member_id"):
        return {
            "response": "품앗이 결과보고는 본인 확인을 하신 뒤에 할 수 있어요.",
            "action": "PUMASI_RESULT_REPORT_MEMBER_ONLY"
        }

    # 모집을 쓰던 중에 넘어왔으면 그 내용은 지우지 않는다 ("품앗이 사람 모집해줘" 하면 이어서 빠진 것만 묻는다)
    kept = " 작성하던 모집 내용은 그대로 남겨 둘게요." if state.get("pumasi_request_state") else ""
    return {
        "response": "품앗이 결과보고 화면을 열어드릴게요." + kept,
        "action": "PUMASI_RESULT_REPORT"
    }