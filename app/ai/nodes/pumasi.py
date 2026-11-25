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
from app.core.time import now_kst
from app.ai.llm import model
# [백엔드 수정] 백엔드 오류(회원 전용 등)를 사용자 문장으로 안내하고, 단말 키(X-Kiosk-Key)를 함께 보내기 위한 도구
from app.ai.services.backend_client import BackendUserError, auth_headers, check_response
from app.ai.services.list_filter import (  # 목록 검색 공통 도구 [AI 추가] 260929
    compact, describe_date_range, in_date_range, korean_day, normalize_date_range, today_line, valid_day,
    WEEKDAYS,  # [AI 추가] 261104
)
from app.ai.services.korean_dates import (
    take_request_date, find_request_date, REQUEST_RELATIVE_DAYS, REQUEST_DAY_ONLY_RE, WEEKDAY_INDEX, REQUEST_DATE_RE,
    day_only_date,  # keywords.py 가 pumasi.day_only_date 로 쓴다
)
from app.ai.services.korean_time import (
    REQUEST_TIME_SLOTS, REQUEST_TIME_SLOT_RE, TIME_SLOT_LABELS,
    clock_minutes, clock_text, convert_to_24hour, time_slot_for_range, valid_time_range,
    take_time_answer,  # [AI 추가] 261112
    pumasi_time_words,  # [AI 추가] 261120 목록·지원·취소 문장의 시간을 화면과 같게
    CLOCK_RE, clock_parts, resolve_request_times, period_question, period_retry_notice,  # [AI 추가] 261113 오전·오후 되묻기
)
from app.ai.services.pumasi_service import (
    same_task_pumasi, names_pumasi, same_task_dates_question,  # [AI 추가] 261120 같은 할 일 여러 건 -> 후보·날짜 질문
    has_filter_cue, has_request_slot_cue, 
    fetch_my_pumasi_application_list,
    fetch_my_pumasi_request_list,  # [AI 추가] 261115
    fetch_pumasi_list,
    fetch_my_confirmed_pumasi_schedule,
    create_pumasi_request,
    fetch_my_display_name,  # [AI 추가] 261125 "우리 집" -> "(이름)의 집 앞"
    change_pumasi_application,  # 260924 추가
    cancel_existing_pumasi_application,  # 품앗이 지원 취소 (260928)
    is_my_application_request,
    is_my_request_request,  # [AI 추가] 261115
    already_applied, apply_duplicate_response,  # [AI 추가] 261119
    is_request_no_value, answer_text, 
    take_request_time_slot, take_request_headcount, 
    MY_APPLICATION_KEYWORDS, APPLICATION_CANCEL_KEYWORDS, PUMASI_FAST_COMMON_WORDS, PUMASI_FAST_LIST_RE, 
    PUMASI_FAST_APPLY_WORDS, PUMASI_FAST_APPLY_RE, PUMASI_FAST_APPLY_SELECT_RE, 
    PUMASI_FAST_CANCEL_WORDS, PUMASI_FAST_CANCEL_RE, PUMASI_FAST_CANCEL_SELECT_RE, 
    REQUEST_EQUIPMENT_NONE_RE, REQUEST_NEGATION_RE, REQUEST_ANSWER_TAIL_RE
)
from app.ai.prompts.prompts_pumasi import PUMASI_LIST_FILTER_SYSTEM, PUMASI_REQUEST_INFO_SYSTEM

from app.ai.mocks.mock_data import (
    MOCK_PUMASI_HELP_REQUEST_LIST,
    MOCK_PUMASI_HELP_APPLICATION,
)
from app.ai.nodes.fast_words import (  # 품앗이·장터 공통 fast path 도구 [AI 수정] 261016
    fast_text, _fast_words, parse_order, pick_by_order, is_plain_request,
    ORDINAL_RE, SELECT_COMMON_WORDS, CANCEL_STOP_RE,
)


# # 품앗이 닫힌 선택지 분류 (Jev) # # [AI 추가] 261008
# 정해진 선택지 중 하나를 고르는 판단은 GPT structured output 대신 TypeSafeClassifier 로 한다 (supervisor 와 같은 방식).
# 날짜·장소·인원 같은 값을 뽑는 일(모집 정보, 목록 검색 조건)만 GPT 로 한다.
pumasi_classifier = TypeSafeClassifier()

def classify_pumasi_choice(tag: str, choice: Choice, state: dict) -> str:
    decision = pumasi_classifier.invoke({"state": state, "questions": {tag: choice}})
    answer = decision.choices[tag]

    print(
        f"[품앗이 분류] {tag} (jev)",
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
        # [AI 수정] 261115 FE 회신(261114): 「내가 함께할 일」 「내가 모집한 품앗이」가 남의 모집 목록(E-06)으로 가던 것을
        # 모집 목록 / 내가 지원한 것(E-10 함께할 일 탭) / 내가 모집한 것(E-10 모집한 일 탭) 셋으로 나눈다
        "PUMASI_LIST": (
            "다른 사람들이 등록한 품앗이 모집 목록을 보려는 경우 (지금 지원할 수 있는 일 찾기). "
            "장소·할 일·날짜·기간·시간대 조건으로 목록을 추려 보는 것도 포함한다. "
            "본인이 이미 지원·신청한 것이나 본인이 모집한 것을 보려는 말은 여기가 아니다. "
            "예: 품앗이 뭐 있나?, 도움 필요한 일 있나?, 도와줄 일 있어?, "
            "장소가 마을회관인 것만 보여줘, 이번 주 오후에 하는 거 있나?"
        ),
        "PUMASI_MY_APPLICATION_LIST": (
            "본인이 이미 지원·신청·참여하기로 한 품앗이(내가 함께할 일)를 확인하려는 경우. "
            "예: 내가 신청한 품앗이 보여줘, 나 품앗이 뭐 신청해놨는지 확인하고 싶어, 내가 함께할 일 뭐 있어?, "
            "내가 지원한 내역 보여줘, 내가 도와주기로 한 거 뭐였지?, 내 품앗이 참여 내역 좀 보자."
        ),
        "PUMASI_MY_REQUEST_LIST": (
            "본인이 모집·등록한 품앗이(내가 모집한 일)를 확인하려는 경우. 새로 모집하는 것이 아니라 이미 올린 것을 본다. "
            "예: 내가 모집한 품앗이 보여줘, 내가 올린 품앗이 뭐 있어?, 내가 사람 구한 거 어떻게 됐어?, "
            "내 모집 몇 명 왔어?"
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


def other_pumasi_intent(text: str) -> Optional[str]:  # [AI 추가] 261012
    # 모집 도중 나온 다른 요청이 모집이 아닌 품앗이 기능(결과 보고·목록·지원·취소)이면 그 intent, 아니면 None.
    intent = classify_pumasi_choice("route", PUMASI_ROUTE_CHOICE, {"user_message": text})
    return None if intent == "PUMASI_REQUEST" else intent


# 품앗이 노드
def pumasi_node(state: AppState):
    text = state.get("user_message", "").strip()
    
    ## 품앗이 취소 ##
    # 지원 취소 진행 중: 취소할 품앗이를 고르는 단계 ("내가 지원한 고추 따기" 같은 답이 지원 내역 조회로 가지 않도록 가장 먼저 본다)
    if state.get("action") == "pumasi_cancel_selection":  # [AI 추가] 260928 [AI 수정] 261019
        return {
            "pumasi_intent": "PUMASI_CANCEL",
            "active_flow": "pumasi"
        }

    # 지원 취소 진행 중: "정말 취소할까요?" 에 대한 답
    if state.get("action") == "pumasi_cancel_confirm":  # [AI 추가] 260928
        decision = classify_pumasi_choice(  # [AI 수정] 261008 LLM -> Jev
            "cancel_confirm", PUMASI_CANCEL_CONFIRM_CHOICE, {"user_message": text}
        )

        return {
            "pumasi_intent": "PUMASI_CANCEL",
            "pumasi_cancel_confirm": decision,
            "active_flow": "pumasi"
        }
    ## 품앗이 취소 ##

    ## 품앗이 목록 ##
    # 0. 사용자가 명시적으로 목록/지원내역/모집내역 조회를 요청한 경우 (취소 의사가 담긴 말은 제외)
    # [AI 수정] 261115 PUMASI_LIST 하나로 보내던 것을 내 지원(PUMASI_MY_APPLICATION_LIST)·내 모집(PUMASI_MY_REQUEST_LIST)으로 바로 나눈다
    if not any(keyword in text for keyword in APPLICATION_CANCEL_KEYWORDS):
        if is_my_request_request(text):
            intent = "PUMASI_MY_REQUEST_LIST"
        elif is_my_application_request(text):
            intent = "PUMASI_MY_APPLICATION_LIST"
        elif "품앗이 목록" in text:
            intent = "PUMASI_LIST"
        else:
            intent = None
        if intent:
            return {
                "pumasi_intent": intent,
                "active_flow": "pumasi"
            }

    # 1. 이미 지원 목록을 보여준 상태 -> 다음 발화는 지원할 품앗이를 고르는 단계
    if state.get("action") == "pumasi_apply_selection":  # [AI 수정] 261022 PUMASI_APPLY_LIST -> pumasi_apply_selection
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
    if state.get("action") == "pumasi_request_confirm":  # [AI 수정] 261023 pumasi_confirm -> pumasi_request_confirm
        decision = classify_pumasi_choice(  # [AI 수정] 261008 LLM -> Jev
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
    # 명백한 값은 pumasi_request 가 Python 으로 처리하므로 Jev 를 부르지 않는다. [AI 수정] 261111 즉시 출동 요청 처리 삭제
    if state.get("action") == "PUMASI_REQUEST_COLLECTING":
        missing_fields = state.get("pumasi_missing_fields") or []
        expected_field = missing_fields[0] if missing_fields else None
        disposition = None

        is_request_answer = parse_request_answer(text, expected_field, state.get("pumasi_request_state")) is not None  # [AI 수정] 261111 변수명 변경 : 품앗이 모집에 대한 것인지?
        if expected_field and not is_request_answer:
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
        if plain_apply or parse_order(text, PUMASI_FAST_APPLY_SELECT_RE) is not None:
            print("[품앗이] 목록 보고 지원 (rule-based)")  # [AI 수정] 261021 [pumasi-fastpath] apply to the list just shown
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

def route_after_pumasi(state: AppState):  # "PUMASI_REQUEST", "PUMASI_APPLY", "PUMASI_LIST", "PUMASI_MY_APPLICATION_LIST", "PUMASI_MY_REQUEST_LIST", "PUMASI_CANCEL", "PUMASI_RESULT_REPORT"
    return state.get("pumasi_intent")


# # 품앗이 목록 검색 조건 # # [AI 추가] 260928
# "장소가 마을회관인 것만", "25일 거", "이번 주 오후에 있는 거" 처럼 조건을 말하면 목록을 추려서 보여준다.
class PumasiListFilter(BaseModel):
    place: Optional[str] = None  # 장소에 들어가는 말 (예: "마을회관")
    task: Optional[str] = None  # 할 일에 들어가는 말 (예: "고추")
    date_from: Optional[str] = None  # YYYY-MM-DD (이 날부터)
    date_to: Optional[str] = None  # YYYY-MM-DD (이 날까지)
    time_slot: Optional[Literal["MORNING", "AFTERNOON", "ALL_DAY"]] = None

pumasi_list_filter_model = model.with_structured_output(PumasiListFilter)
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


# 목록 검색 조건: Python 먼저 [AI 추가] 261012
# 1) 지금 목록에 있는 할 일 이름 2) 장소 이름 3) 시간대 4) 날짜(오늘·내일·10월 20일…) 로 조건이 다 정해지면 LLM 를 부르지 않는다.
# 모르는 말이 남으면(기간, '밤', 목록에 없는 이름 등) 기존대로 LLM 로 조건을 뽑는다.
# 목록을 추리는 조건이므로 부분 일치가 여러 품앗이에 걸리면 걸리는 것을 모두 보여준다 (한 건을 골라 지원하는 것은 지원 흐름에서 따로 확인한다).
LIST_CORE_PARTICLE_RE = re.compile(r"^(?:에서|에|으로|로)|(?:에서|에|으로|로|은|는|이|가|을|를|만|인)$")
def find_list_filter(text: str, items: list[dict], filler_re: re.Pattern = PUMASI_FAST_LIST_RE) -> Optional[PumasiListFilter]:
    t = answer_text(text)
    found_filter = PumasiListFilter()

    if REQUEST_DATE_RE.search(t):  # 날짜는 하루만 (기간·여러 날짜는 LLM)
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
        print("[품앗이] 키워드 필터링 (rule-based)", found.model_dump(exclude_none=True))  # [AI 수정] 261021 [pumasi-fastpath] list filter by python
        return found
    return extract_pumasi_list_filter(text)

def pumasi_item_line(i: int, p: dict) -> str:  # 모집 목록 한 줄
    return (
        f'{i}. {p["task"]} / '
        f'{p["work_date"]} / '
        f'{pumasi_time_words(p)} / '  # [AI 수정] 261120 p["time_slot"]["label"] -> pumasi_time_words(p)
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
    # [AI 수정] 261115 Jev 가 내 지원(PUMASI_MY_APPLICATION_LIST)·내 모집(PUMASI_MY_REQUEST_LIST)으로 고른 경우도 본다
    intent = state.get("pumasi_intent")
    if intent == "PUMASI_MY_REQUEST_LIST":
        return my_request_list_response(state, text)
    if intent == "PUMASI_MY_APPLICATION_LIST" or is_my_application_request(text):
        return my_application_list_response(state, text)

    all_pumasi = fetch_pumasi_list()
    pumasi = all_pumasi.copy()

    # 검색 조건 (장소, 할 일, 날짜·기간, 시간대) [AI 추가] 260928
    # [AI 수정] 261008 "품앗이 뭐 있어?" 처럼 조건이 없는 말은 GPT 로 조건을 뽑지 않는다
    # [AI 수정] 261012 목록에 있는 이름·명백한 날짜/시간대로 정해지는 조건도 GPT 없이
    if is_plain_request(text, PUMASI_FAST_LIST_RE):
        print("[품앗이] 목록 확인 (rule-based)")  # [AI 수정] 261021 [pumasi-fastpath] list without filter (filter extraction skipped)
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

    closing = "궁금한 품앗이 요청사항이 있으면 말씀해 주세요."  # [AI 수정] 261016 소리로도 읽어야 해서 따로 둔다
    lines.append("")
    lines.append(closing)

    # 지원 가능 목록 화면(E-06)으로 보낸다 [AI 수정] 260929
    # pumasi_help_request_list 는 지원 흐름의 지원 가능 목록 전용이라 여기서는 채우지 않는다 [AI 수정] 260929
    # 보여준 목록(검색 결과)은 다음 턴의 "나도 참여할게", "2번 할게" 가 가리킬 수 있도록 남긴다 [AI 추가] 261012
    return {
        "pumasi_last_list": pumasi,
        "pumasi_list_followup": None,
        "action": "PUMASI_HELP_REQUEST_LIST",
        "response": "\n".join(lines),  # 화면·자막·테스트에는 품앗이 목록까지 전부 보여준다
        # [AI 추가] 261016 소리로는 첫 문장과 마지막 안내만 읽는다 (품앗이 목록은 화면에 보인다). 목록이 없으면 짧아서 전체를 읽는다
        "speech": [lines[0], closing] if pumasi else None,
    }

def my_application_list_response(state: AppState, text: str) -> dict:  # 내 지원 내역 (E-10)
    # 지원 완료(APPLIED)와 지원 취소(CANCELLED)를 작업일까지 보여주고, 작업일이 지난 다음 날부터 뺀다.
    # [AI 수정] 261008 APPLIED 만 보여주도록 바뀌어 지원 취소 내역이 사라지던 것을 이전 정책대로 되돌림
    # (취소할 수 있는 목록은 my_cancelable_applications 에서 따로 APPLIED 만 고른다)
    # 모집 목록(모집 중·모집 완료만 옴)과 맞춰 보지 않고, 모집 정보가 함께 오는 내 지원 내역 API 를 쓴다.
    my_result = fetch_my_pumasi_application_list(state.get("member_id"))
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
                f'{pumasi_time_words(application)} / '  # [AI 수정] 261120 application["time_slot"]["label"] -> pumasi_time_words(application)
                f'{application["place"]} / '
                f'{(application.get("status") or {}).get("label", "")}'  # [AI 수정] 261008 지원 완료 / 지원 취소
            )

    # 내 지원 내역만 요청하면 백엔드가 내 품앗이 화면(E-10)으로 보낸다 [AI 수정] 260929
    listed = my_result.get("success") and my_applications  # [AI 추가] 261016 지원 내역 목록을 보여주는지
    return {
        "my_pumasi_application_list": my_applications,  # [AI 추가] 260929
        "pumasi_list_followup": None,
        "action": "PUMASI_MY_APPLICATION_LIST",
        "response": "\n".join(lines),  # 화면·자막·테스트에는 지원 내역까지 전부 보여준다
        # [AI 추가] 261016 소리로는 첫 문장만 읽는다 (지원 내역은 화면에 보인다). 불러오지 못했거나 없으면 짧아서 전체를 읽는다
        "speech": [lines[0]] if listed else None,
    }

def my_request_list_response(state: AppState, text: str) -> dict:  # 내가 모집한 품앗이 (E-10 「내가 모집한 일」 탭) [AI 추가] 261115
    # 작업일이 오늘 이후인 내 모집만 보여준다 (지원 내역과 같은 기준). API MVP-19 /me/help-requests
    my_result = fetch_my_pumasi_request_list(state.get("member_id"))
    today = now_kst().date().isoformat()
    my_requests = [
        request
        for request in (my_result.get("data", []) if my_result.get("success") else [])
        if str(request.get("work_date", ""))[:10] >= today
    ]

    if is_plain_request(text, PUMASI_FAST_LIST_RE):
        list_filter = None
    else:
        list_filter = pumasi_list_filter(text, my_requests)
    filtered = has_list_filter(list_filter)
    if filtered:
        my_requests = [r for r in my_requests if matches_list_filter(r, list_filter)]

    lines = ["내가 모집한 품앗이예요."]
    if not my_result.get("success"):
        lines.extend(my_result.get("user_sentences") or ["모집한 품앗이를 불러오지 못했어요."])
    elif not my_requests:
        lines.append("해당 조건으로 모집한 품앗이가 없어요." if filtered else "아직 모집한 품앗이가 없어요.")
    else:
        for i, request in enumerate(my_requests, 1):
            status = request.get("status") or request.get("request_status") or {}  # 백엔드는 status, 모의 데이터는 request_status
            lines.append(
                f'{i}. {request["task"]} / '
                f'{request["work_date"]} / '
                f'{pumasi_time_words(request)} / '  # [AI 수정] 261120 (request.get("time_slot") or {}).get("label", "") -> pumasi_time_words(request) 
                f'{request.get("place", "")} / '
                f'{request.get("applied_count", 0)}/{request.get("headcount", 0)}명 / '
                f'{status.get("label", "")}'
            )

    listed = my_result.get("success") and my_requests
    return {
        "pumasi_list_followup": None,
        "action": "PUMASI_MY_REQUEST_LIST",
        "response": "\n".join(lines),  # 화면·자막·테스트에는 목록까지 전부 보여준다
        "speech": [lines[0]] if listed else None,  # 소리로는 첫 문장만 (목록은 화면에 보인다)
    }


# # 품앗이 지원 # #
class PumasiApplyDecision(BaseModel):
    has_target: bool  # False: 그냥 "품앗이 지원하고 싶다", True: 특정 품앗이를 지목
    help_request_id: str | None = None  # help_request_id: 지목한 품앗이가 목록에 존재하면 그 ID
    wants_filter: bool = False  # True: 장소·날짜 등 조건으로 목록을 추려 달라는 요청 [AI 추가] 260928

# [백엔드 추가] 261012
def _unique_named_pumasi(text: str, available_list: list) -> dict | None:
    # "10월 11일", "2026-10-11", 할 일 이름이 가리키는 품앗이가 하나일 때만 고른다.
    hits = []
    for item in available_list:
        date = str(item.get("work_date") or "")
        task = str(item.get("task") or "")
        spoken_date = ""
        parts = date.split("-")
        if len(parts) == 3 and parts[1].isdigit() and parts[2].isdigit():
            spoken_date = f"{int(parts[1])}월 {int(parts[2])}일"
        if (date and date in text) or (spoken_date and spoken_date in text) or (task and task in text):
            hits.append(item)
    if len(hits) == 1:
        return hits[0]
    return None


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
                "searched_help_ids": [],  # [AI 추가] 261120 조건에 맞는 후보 0건 -> E-06 「찾는 품앗이가 없어요」 + [전체 보기]
                "action": "pumasi_apply_selection"  # [AI 수정] 261022 PUMASI_APPLY_LIST -> pumasi_apply_selection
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
            f"{pumasi_time_words(item)} / "  # [AI 수정] 261120 item['time_slot']['label'] -> pumasi_time_words(item): 시각이 있으면 「오전 9시 ~ 오전 11시」, 없으면 오전/오후/종일
            f"{item['place']} / "
            f"남은 인원 {remaining}명"
        )

    # [AI 수정] 261016 소리로도 읽어야 해서 따로 둔다. [AI 수정] 261120 같은 할 일이 날짜만 다르면 날짜로 묻는다
    closing = same_task_dates_question(available_list) or "어떤 품앗이에 지원하시겠어요?"  # 같은 일·다른 날짜면 「N월 N일, N월 N일 중 언제 가실까요?」, 아니면 예전 질문
    lines.append(closing)

    return {
        "pumasi_help_request_list": available_list,
        # [AI 추가] 261120 조건으로 추린 후보면 읽어 준 번호 순서 그대로 ID 를 보낸다 -> E-06 이 그 모집만 같은 순서로 보여 준다.
        # 조건 없는 전체 목록이면 None (E-06 이 지금처럼 전체 목록)
        "searched_help_ids": [item["help_request_id"] for item in available_list] if filtered else None,
        "response": "\n".join(lines),  # 화면·자막·테스트에는 품앗이 목록까지 전부 보여준다
        "speech": [lines[0], closing],  # [AI 추가] 261016 소리로는 첫 문장과 마지막 질문만 읽는다 (품앗이 목록은 화면에 보인다)
        "action": "pumasi_apply_selection"  # [AI 수정] 261022 PUMASI_APPLY_LIST -> pumasi_apply_selection
    }

def apply_from_shown_list(shown_list: list[dict], all_list: list[dict], available_list: list[dict]) -> dict:  # [AI 추가] 261012
    """직전에 보여준 목록/검색 결과에 대고 대상 없이 지원하겠다고 함."""
    # 1건: 그 품앗이가 대상 (모집 완료 등 지원할 수 없으면 select_apply_target 이 알려 준다)
    if len(shown_list) == 1:
        return select_apply_target(shown_list[0]["help_request_id"], all_list, available_list)

    # 0건: 없는 대상을 고르지 않고 지원할 수 있는 품앗이를 보여준다
    if not shown_list:
        result = apply_list_response(available_list, None)
        none_found = "방금 찾은 조건에 맞는 품앗이는 없어요."  # [AI 수정] 261016 화면 문장과 읽기 문장에 같이 쓰려고 따로 둔다
        return {
            **result,
            "response": f"{none_found}\n" + result["response"],
            # [AI 추가] 261016 없다는 안내도 소리로 읽는다. 지원할 품앗이도 없으면(speech 없음) 짧은 문장이라 전체를 읽는다
            "speech": [none_found, *result["speech"]] if result.get("speech") else None,
        }

    # 여러 건: 임의로 고르지 않고, 보여준 번호 그대로 어느 것인지 묻는다
    lines = ["방금 보여드린 품앗이 중 어느 것에 지원하시겠어요? 번호나 이름으로 말씀해 주세요."]
    lines.extend(pumasi_item_line(i, item) for i, item in enumerate(shown_list, 1))
    return {
        "pumasi_help_request_list": shown_list,
        "response": "\n".join(lines),  # 화면·자막·테스트에는 품앗이 목록까지 전부 보여준다
        "speech": [lines[0]],  # [AI 추가] 261016 소리로는 묻는 문장만 읽는다 (품앗이 목록은 화면에 보인다)
        "action": "pumasi_apply_selection"  # [AI 수정] 261022 PUMASI_APPLY_LIST -> pumasi_apply_selection
    }

def has_apply_task_match(text: str, available_list: list[dict]) -> bool:  # [AI 추가] 261120 말한 할 일이 없거나, 있으면 그 할 일의 지원 가능 모집이 있는지
    from app.ai.keywords import apply_task_name  # 순환 import 방지 (아래 apply_not_found_response 와 같은 이유)

    task = apply_task_name(text)  # 「감자 캐는 거 갈게」 -> 「감자 캐기」
    if not task:  # 할 일을 말하지 않았으면(「품앗이 하나 해볼까」) 없는 모집이 아니다 -> 지금처럼 목록
        return True
    
    return any(compact(task) in compact(item.get("task")) for item in available_list)  # 「감자캐기」가 들어간 모집이 하나라도 있으면 True

def apply_not_found_response(text: str, available_list: list[dict]) -> dict:  # [AI 추가] 261120 FE 확인 부탁 261119 4번
    """말한 모집이 없을 때. 「등록되어 있지 않습니다」만 말하고 멈추지 않고, 없다고 알린 뒤 지원 가능한 전체 목록(E-06)을 보여 준다.
    (「감자 캐는 거 갈게」와 「감자 캐는 품앗이 지원할래」가 LLM 판단에 따라 목록·멈춤으로 갈리던 것을 목록으로 맞춘다)"""
    from app.ai.keywords import apply_task_name  # keywords.py 가 이 파일을 불러오므로 여기서 불러온다 (순환 import 방지)

    task = apply_task_name(text)  # 말한 할 일 이름 (키워드 칩과 같은 이름: 「감자 캐는」 -> 「감자 캐기」). 못 찾으면 None
    notice = f"지금은 {task} 모집이 없어요." if task else "말씀하신 품앗이는 지금 모집이 없어요."  # 할 일 이름을 못 찾으면 이름 없이
    result = apply_list_response(available_list, None)  # 조건 없는 지원 가능 목록 (searched_help_ids 는 null -> E-06 전체 목록)

    return {
        **result,
        "response": f"{notice}\n{result['response']}",  # 없다는 안내 + 목록 (화면·자막)
        "speech": [notice, *result["speech"]] if result.get("speech") else None,  # 소리: 안내 + 첫 문장 + 질문. 지원할 것도 없으면(speech 없음) 전체를 읽는다
        "action": "pumasi_apply_selection",  # E-06 으로 이동 (지원 가능한 것이 하나도 없어도 화면은 E-06)
    }

def select_apply_target(help_request_id: Optional[str], all_list: list[dict], available_list: list[dict], text: str = "") -> dict:  # 지목한 품앗이 확인 [AI 수정] 261120 text: 없는 모집 안내에 쓸 말
    # 2. 특정 항목을 말했지만 존재하지 않음 [AI 수정] 261120 PUMASI_APPLY_NOT_FOUND(멈춤) -> 없다고 알리고 지원 가능 목록(E-06)
    if help_request_id is None:
        return apply_not_found_response(text, available_list)

    # 3. 존재하는 항목 찾기 (번호로 골랐어도 방금 불러온 최신 목록에서 다시 찾는다)
    selected = next(
        (
            item for item in all_list
            if item["help_request_id"] == help_request_id
        ),
        None
    )

    if selected is None:  # 목록에 없는 ID (「HR999 지원할래」) [AI 수정] 261120 위와 같이 목록으로
        return apply_not_found_response(text, available_list)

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


def pumasi_apply_node(state: AppState):  # 품앗이 지원 노드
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
            # [AI 추가] 261124 E-08 버튼 진입 뒤 바로 「응」: 모집 ID 만 알고 글 내용이 없다 -> 등록 전에 최신 목록에서 채운다
            #   (소리로 물은 질문을 거치지 않았으므로 마감·삭제·이미 지원함도 여기서 확인한다)
            if "task" not in (state.get("selected_pumasi") or {}):
                latest = latest_apply_target(state)
                if latest is False:
                    return {"response": "지금 품앗이 정보를 불러오지 못했어요. 잠시 후 다시 말씀해 주세요."}  # E-08 유지
                if latest is None or not can_apply_now(latest):
                    return {
                        "response": "그 품앗이는 지금 지원할 수 없어요. 화면에서 다시 골라 주세요.",
                        "action": "pumasi_apply_selection", "selected_pumasi": None, "last_question": None,
                    }
                if applied_already(latest):
                    return {**apply_duplicate_response(latest["help_request_id"]), "selected_pumasi": latest, "last_question": None}
                state = {**state, "selected_pumasi": latest}
                print(f"[화면 질문] 버튼 진입 뒤 승낙 -> 최신 목록의 모집({latest['help_request_id']})으로 지원 등록")
                return {**connect_backend_pumasi_apply_node(state), "selected_pumasi": latest, "last_question": None}

            # [백엔드 수정] 261116 — 존재하지 않는 함수명 오타로 NameError 나던 것 고침
            # [AI 수정] 261120 확정했으면 기다리던 질문(last_question)도 끝 (지원 성공·실패·중복 모두)
            return {**connect_backend_pumasi_apply_node(state), "last_question": None}

        # [AI 추가] 261124 재질문(분류기가 뜻으로 알아들음): 같은 확인 질문을 최신 내용으로 다시 읽는다. 신청하지 않고 E-08 유지
        #   confirm_pumasi_apply_node 는 pumasi_apply_confirm 을 비워 두고 action 을 그대로 두므로 route_after_pumasi_apply -> end
        if decision == "repeat":
            print("[재질문] 분류기가 다시 말해 달라는 말로 봄 -> 지원 확인 질문을 다시 읽는다")
            return confirm_pumasi_apply_node(state)

        if decision == "reject":
            return {
                "response": "알겠습니다. 다른 품앗이를 골라 주세요.",
                "action": "pumasi_apply_selection",  # [AI 수정] 261022 PUMASI_APPLY_LIST -> pumasi_apply_selection
                "last_question": None,  # [AI 추가] 261120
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
        print("[품앗이] 새 지원으로 넘기지 않고 어떤 품앗이인지 다시 묻는다 (rule-based)")  # [AI 수정] 261021 [pumasi-fastpath] repeat without target -> clarify
        return repeat_clarify_response(state)

    # 지원 가능한 품앗이
    available_list = [
        item for item in all_list if item["request_status"]["code"] == "RECRUITING" and item["applied_count"] < item["headcount"]
    ]

    # 화면에 번호를 붙여 보여준 목록 ("2번 할게" 를 알아듣기 위해) [AI 추가] 260928
    shown_list = (state.get("pumasi_help_request_list") or []) if state.get("action") == "pumasi_apply_selection" else []  # [AI 수정] 261022 PUMASI_APPLY_LIST -> pumasi_apply_selection
    # 직전에 일반 목록/검색 결과를 보여줬다면 그 목록이 번호·"나도 참여할게" 가 가리키는 대상이다 [AI 추가] 261012
    after_list = state.get("action") == "PUMASI_HELP_REQUEST_LIST" and state.get("pumasi_last_list") is not None
    if after_list:
        shown_list = state["pumasi_last_list"]

    # # fast path: LLM 없이 정해지는 경우 # # [AI 추가] 261008
    # B. 직전에 보여준 목록에서 번호로 고름 ("1번", "첫 번째 거 할게", "마지막 거")
    if shown_list and (order := parse_order(text, PUMASI_FAST_APPLY_SELECT_RE)) is not None:
        picked = pick_by_order(order, shown_list)
        if picked is None:
            return {
                "response": f"목록에 {order}번은 없어요. 1번부터 {len(shown_list)}번 중에서 골라 주세요.",
                "pumasi_help_request_list": shown_list,
                "action": "pumasi_apply_selection"  # [AI 수정] 261022 PUMASI_APPLY_LIST -> pumasi_apply_selection
            }
        print(f"[품앗이] 보여준 목록의 {order}번 째 것을 골라 지원 대상 정함 -> {picked['help_request_id']} (rule-based)")  # [AI 수정] 261021 [pumasi-fastpath] apply select by order {order} -> {picked['help_request_id']}
        return select_apply_target(picked["help_request_id"], all_list, available_list)

    # C. 'HR004' 처럼 ID 를 직접 말함
    has_id, picked = find_by_help_request_id(text, all_list)
    if has_id:
        print(f"[품앗이] 말한 ID로 지원 대상 선택 -> {picked['help_request_id'] if picked else '목록에 없는 ID'} (rule-based)")  # [AI 수정] 261021 [pumasi-fastpath] apply select by help_request_id
        return select_apply_target(picked["help_request_id"] if picked else None, all_list, available_list, text)  # [AI 수정] 261120 

    # A. 대상·조건 없이 지원하고 싶다고만 말함 ("품앗이 지원하고 싶어", "일손 좀 돕고 싶어")
    # [AI 추가] 261012 직전 검색 결과가 있으면 그 결과를 대상으로 본다 ("창고에 쌀 포대 옮기기 보여줘" -> "나도 참여할게")
    if after_list and is_plain_request(text, PUMASI_FAST_APPLY_RE):
        return apply_from_shown_list(shown_list, all_list, available_list)

    if is_plain_request(text, PUMASI_FAST_APPLY_RE):
        print("[품앗이] 대상 없이 지원 요청 -> 지원 가능한 목록 보여줌 (rule-based)")  # [AI 수정] 261021 [pumasi-fastpath] plain apply -> available list
        return apply_list_response(available_list, None)

    # D. 할 일 이름으로 하나를 분명하게 지목함 ("고추 따기 할게" -> "고추밭 고추 따기")
    if picked := find_unique_task_match(text, all_list, PUMASI_FAST_APPLY_RE):
        print(f"[품앗이] 할 일 이름으로 지원 대상 선택 -> {picked['help_request_id']} (rule-based)")  # [AI 수정] 261021 [pumasi-fastpath] apply select by task -> {picked['help_request_id']}
        return select_apply_target(picked["help_request_id"], all_list, available_list)

    # E. 장소·날짜·시간대 조건이 있어 보이면 지원 판단(GPT) 없이 조건만 뽑아 목록을 추린다
    # [AI 수정] 261012 목록의 이름·명백한 날짜/시간대로 정해지면 조건 추출 GPT 도 부르지 않는다
    if has_filter_cue(text):
        list_filter = pumasi_list_filter(text, all_list, PUMASI_FAST_APPLY_RE)
        if has_list_filter(list_filter):
            # 날짜·할 일로 지목했고 그 조건에 맞는 지원 가능한 품앗이가 하나뿐이면 목록 대신 바로 지원 확인 [AI 추가] 261012
            # ("9월 22일 거 지원할래" -> 그날 지원 가능한 것이 하나면 그것). 장소·시간대만 말했으면 목록을 보여준다.
            if list_filter.date_from or list_filter.task:
                matched = [item for item in available_list if matches_list_filter(item, list_filter)]
                
                # [AI 추가] 261120 FE 확인 부탁 2번: 후보 목록(「11월 23일, 11월 26일 중 언제?」)을 보여 준 뒤 「26일 거」면 그 후보 안에서 먼저 찾는다
                shown_ids = {item["help_request_id"] for item in shown_list}  # 불러온 품앗이 리스트의 아이디
                if shown_ids and len(in_shown := [item for item in matched if item["help_request_id"] in shown_ids]) == 1:  # 조건에 맞는 것 중 보여 준 후보 안에 있는 게 딱 하나면
                    matched = in_shown  # 그 하나로 좁힌다 (같은 날 다른 일이 있어도 후보를 고른 것으로 본다). 0건·여러 건이면 예전대로 전체 기준
                if len(matched) == 1:
                    print(f"[품앗이] 날짜·할 일 조건에 맞는 게 하나뿐이라 지원 대상 선택 -> {matched[0]['help_request_id']} (rule-based)")  # [pumasi-fastpath] apply select by filter -> {matched[0]['help_request_id']}
                    return select_apply_target(matched[0]["help_request_id"], all_list, available_list)
            print("[품앗이] 조건으로 추린 지원 가능한 목록 보여줌 (rule-based)")  # [pumasi-fastpath] apply with filter (apply decision skipped)
            return apply_list_response(available_list, list_filter)

    # # 그 밖에 의미로 판단해야 하는 경우만 LLM # #
    # LLM에게 비교할 품앗이 목록 제공
    task_list = "\n".join(  # [AI 수정] 260928
        f"- {item['help_request_id']}: {item['task']} / {item['work_date']} / "
        f"{pumasi_time_words(item)} / {item['place']} "  # [AI 수정] 261120 item['time_slot']['label']} -> pumasi_time_words(item)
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

    decision = model.with_structured_output(PumasiApplyDecision).invoke(prompt)

    # [백엔드 추가] 261012
    # 날짜나 할 일이 목록의 하나와만 맞으면, 고르지 못했다고 해도 그 품앗이로 연다.
    if not decision.has_target and not decision.wants_filter:
        named = _unique_named_pumasi(text, available_list)
        if named:
            decision.has_target = True
            decision.help_request_id = named["help_request_id"]

    # 1. 특정 항목을 말하지 않은 경우 → 지원 가능 목록 (조건을 말했으면 그 조건으로 추린다)
    if not decision.has_target or decision.wants_filter:  # [AI 수정] 260928
        # [AI 추가] 261120 FE 확인 부탁 4번: LLM 이 「대상 없음」으로 봐도 할 일을 말했는데(「감자 캐는 거 갈게」) 맞는 모집이 없으면
        # 「목표는 있는데 없음」과 같은 답(「지금은 감자 캐기 모집이 없어요」 + 목록)으로 맞춘다
        if not decision.wants_filter and not has_apply_task_match(text, available_list):
            return apply_not_found_response(text, available_list)
        list_filter = extract_pumasi_list_filter(text) if decision.wants_filter else None  # [AI 추가] 260928
        return apply_list_response(available_list, list_filter)  # [AI 수정] 261008 fast path 와 같은 목록 출력을 함께 쓴다

    # [AI 추가] 261120 FE 확인 부탁 2번: 할 일이 같은 지원 가능 모집이 여러 건인데(「풀 뽑는 거 갈게」 -> 11/23·11/26)
    # 날짜·장소로 하나를 짚지 않았으면 llM이 고른 하나로 바로 묻지 않고, 그 후보들만 보여 주며 언제 갈지 묻는다.
    # 보여 준 목록이 있으면(번호·「그거」 등) llM이 그 목록에서 고른 것을 그대로 쓴다.
    if not shown_list:  # 보여 준 목록 없이 처음 말한 지원일 때만
        picked = next((item for item in available_list if item["help_request_id"] == decision.help_request_id), None)  # LLM이 고른 모집 (지원 가능한 것 중에서)
        same_task = same_task_pumasi(picked, available_list) if picked else []  # 그 모집과 할 일 이름이 같은 지원 가능 모집들 (자기 자신 포함)
        if len(same_task) > 1 and not names_pumasi(text, picked):  # 같은 일이 2건 이상인데 말에 그 모집의 날짜·장소가 없으면 = LLM이 임의로 고른 것
            print(f"[품앗이] 할 일이 같은 모집이 {len(same_task)}건이라 하나를 고르지 않고 후보 목록을 보여줌 (rule-based)")
            return apply_list_response(same_task, PumasiListFilter(task=picked["task"]))  # 후보만 담은 목록 + 날짜 질문 (안내 문장은 「'풀 뽑기' 조건으로 ...」)

    # 2~5. 지목한 항목 확인 [AI 수정] 261008 fast path 와 같은 확인을 함께 쓴다
    return select_apply_target(decision.help_request_id, all_list, available_list, text)

def route_after_pumasi_apply(state: AppState):  # (라우팅 함수) 품앗이 선택할지 말지 결정
    action = state.get("action")

    if action == "PUMASI_APPLY_SELECTED":
        return "selected"

    return "end"

# 품앗이 지원 최종 확인 단계 [AI 수정] 261008 GPT PumasiApplyConfirmDecision -> Jev
PUMASI_APPLY_CONFIRM_CHOICE = Choice(
    instructions=(
        "'이 품앗이에 지원하시겠어요?'라는 질문에 대한 농촌 어르신의 응답을 뜻으로 분류한다. "
        "화면에는 [신청하기]와 [다시 보기](다른 품앗이 목록 보기) 버튼이 있다. "  # [AI 추가] 261124
        "'다시'라는 말이 들어 있어도 질문을 못 들었다는 뜻이면 repeat, 다른 품앗이를 보겠다는 뜻이면 reject 이다."
    ),
    criteria={
        "confirm": "현재 품앗이 지원 내용을 그대로 확정한다. 예: 응, 네, 그래, 할게, 지원해, 좋아, 그렇게 해",
        "reject": "이 품앗이에 지원하지 않거나 다른 품앗이를 보겠다. 예: 아니, 안 할래, 다른 거 볼래, 딴 거 없어?, 다시 볼래, 다시, 지원하지 않을래, 됐어",  # [AI 수정] 261124 다시 보기 표현
        "repeat": "질문을 못 들었거나 못 알아들어서 다시 말해 달라고 한다. 예: 뭐라 했노?, 귀가 어두워서 못 들었어, 다시 좀 얘기해 봐, 무슨 말이여?, 한 번 더 말해 봐",  # [AI 추가] 261124 PM 요청 ②: 정규식(REPEAT_ASK_RE)에 없는 표현도 뜻으로 재질문을 알아듣는다. 신청·거절 둘 중 하나로 억지로 나누지 않음
    },
)

def select_pumasi_apply_node(state: AppState):  # 품앗이 지원 항목 선택 노드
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


def check_pumasi_apply_conflict_node(state: AppState):  # 선택한 품앗이가 일정이 충돌하는지 확인하는 노드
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

# [AI 추가] 261120 지원 확인 질문 앞의 최신 확인 (재질문 「뭐라고?」)
def can_apply_now(item: dict) -> bool:  # 지원 가능 목록과 같은 기준 (모집 중이고 자리가 남음)
    return (item.get("request_status") or {}).get("code") == "RECRUITING" and item.get("applied_count", 0) < item.get("headcount", 0)

def applied_already(item: dict) -> bool:  # 회원 목록의 my_application_status (모의 데이터에는 없음 -> False)
    return (item.get("my_application_status") or {}).get("code") == "APPLIED"

def latest_apply_target(state: AppState) -> Optional[dict] | bool:
    """재질문 때 지금 물을 모집 글. 목록을 다시 받아 찾는다.
    - 화면이 다른 모집(record_id)을 띄우고 있고 그 글이 목록에 있으면 그 글 (대상이 바뀜)
    - 아니면 지난번에 물은 글 (record_id 가 품앗이 ID 가 아니면 목록에 없으니 무시)
    돌려주는 값: 글 / None(없어짐) / False(목록을 못 받음)"""
    selected = state.get("selected_pumasi") or {}
    try:
        items = fetch_pumasi_list()
    except Exception as e:
        print(f"[재질문] 품앗이 목록을 못 받음: {e}")
        return False
    
    by_id = {str(item.get("help_request_id")): item for item in items}
    shown = str((state.get("screen_context") or {}).get("record_id") or "")

    return by_id.get(shown) or by_id.get(str(selected.get("help_request_id")))

# [AI 추가] 261124 PM 요청 ② — E-08 에 버튼으로 들어와 AI 가 물은 기록이 없어도 화면의 모집 ID 로 「지원할지 답을 기다리는 중」으로 본다
#   supervisor.SCREEN_QUESTIONS 에서 부른다. 여기서는 모집 ID 만 담는다: 글 내용은 confirm_pumasi_apply 가 최신 목록에서 채우고 last_question 도 다시 적는다
#   재질문만으로 신청·취소하지 않는다 (confirm_pumasi_apply 는 질문만 만들고 wait -> END)
APPLY_CONFIRM_SCREEN = "E-08"  # 「지원하시겠어요?」 화면 (app/api/ai.py ACTION_SCREEN_MAP 의 pumasi_apply_confirm)
def apply_confirm_from_screen(help_request_id: str) -> dict:
    return {
        "action": "pumasi_apply_confirm",
        "pumasi_apply_confirm": None,
        "selected_pumasi": {"help_request_id": help_request_id},
        "last_question": {"action": "pumasi_apply_confirm", "screen": APPLY_CONFIRM_SCREEN, "target_id": help_request_id},
        "active_flow": "pumasi",  # 다음 「응」「아니」도 품앗이 지원 확인의 답으로 (앞 대화가 장터였어도)
    }

def confirm_pumasi_apply_node(state: AppState):  # 선택한 품앗이 확정 노드 (충돌 없음)
    selected = state.get("selected_pumasi")

    if not selected:
        return {
            "response": "선택한 품앗이를 확인할 수 없습니다."
        }

    # [AI 추가] 261120 이미 이 질문을 한 뒤 다시 들어왔으면(재질문) 날짜·시간 변경, 마감, 삭제를 다시 확인한다
    #   처음 묻는 때는 방금 받은 목록에서 고른 글이라 다시 받지 않는다
    if state.get("action") == "pumasi_apply_confirm":
        latest = latest_apply_target(state)
        if latest is False:  # 목록을 못 받으면 지난번 글로 묻는다 (확인을 못 했다고 막지 않음. 등록 때 서버가 다시 확인한다)
            if "task" not in selected:  # [AI 추가] 261124 E-08 버튼 진입이라 아직 글 내용이 없음 (ID 만 앎) -> 물을 내용이 없으니 다시 말해 달라고 한다 (E-08 유지)
                return {"response": "지금 품앗이 정보를 불러오지 못했어요. 잠시 후 다시 말씀해 주세요."}
            latest = selected
        if latest is None or not can_apply_now(latest):
            return {
                "response": "그 품앗이는 지금 지원할 수 없어요. 화면에서 다시 골라 주세요.",
                "action": "pumasi_apply_selection",
                "selected_pumasi": None,
                "last_question": None,
            }
        selected = latest

    # [AI 추가] 261120 이미 지원한 품앗이면 「지원하시겠어요?」 대신 바로 안내 (화면은 「이미 신청한 내용이에요」인데 질문하던 문제)
    if applied_already(selected):
        return {**apply_duplicate_response(selected["help_request_id"]), "selected_pumasi": selected, "last_question": None}

    response = (
        f"'{selected['task']}' 품앗이에 지원하시겠어요?\n"
        f"날짜: {selected['work_date']}\n"
        f"시간: {pumasi_time_words(selected)}\n"  # [AI 수정] 261120 time_slot 이름표 -> 시작·끝 시각
        f"장소: {selected['place']}"
    )

    return {
        "response": response,
        "action": "pumasi_apply_confirm",
        "pumasi_apply_confirm": None,
        "selected_pumasi": selected,  # [AI 추가] 261120 재질문으로 최신 글을 받았으면 그 글로 지원한다
        # [AI 추가] 261120 재질문에 쓸 질문 스냅샷 (supervisor.waiting_question 이 행동·화면·대상을 대조한다)
        "last_question": {
            "action": "pumasi_apply_confirm",
            "screen": APPLY_CONFIRM_SCREEN,  # pumasi_apply_confirm 화면 (app/api/ai.py ACTION_SCREEN_MAP) [AI 수정] 261124 "E-08" -> 상수
            "target_id": selected["help_request_id"],
            "target_version": selected.get("request_version"),
            "content": {field: selected.get(field) for field in ("work_date", "start_time", "end_time", "time_slot", "place")},
            "text": response,
        },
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

def connect_backend_pumasi_apply_node(state: AppState):  # 품앗이 지원을 확정하면 백엔드로 전송하는 노드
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
            return apply_duplicate_response(help_request_id)  # [AI 수정] 261119 실제 백엔드 경로와 같은 응답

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

    # [AI 추가] 261119 FE 확인 부탁 ① — 「지원하시겠어요?」 뒤 화면(E-08)에서 손으로 [신청하기]를 눌렀으면 AI 는 모른 채 답을 기다린다.
    # 그 뒤 「응」이 오면 다시 신청하지 않고 이미 지원했다고 답한다 (전에는 백엔드 409 를 PUMASI_APPLY_FAILED 로 넘겼고,
    # 손으로 낸 지원으로 정원이 찼으면 「인원이 다 찼어요」라고 잘못 말했다). 지원 내역을 못 불러오면 막지 않는다 (백엔드가 다시 막는다)
    if already_applied(member_id, help_request_id):
        print(f"[품앗이 지원] 이미 지원한 품앗이 -> 다시 신청하지 않음 ({help_request_id})")
        return apply_duplicate_response(help_request_id)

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

            # [AI 추가] 261119 위 확인과 이 요청 사이에 같은 품앗이 지원이 들어온 경우도 이미 지원했다고 답한다
            existing = ((error_data.get("details") or {}).get("existing") or {})
            if error_data.get("error_code") == "SLOT_DUPLICATE_APPLICATION" and existing.get("help_request_id") == help_request_id:
                return apply_duplicate_response(help_request_id)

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

# 품앗이 일정 충돌 있음 [AI 수정] 261008 GPT PumasiApplyConflictDecision -> Python fast path + Jev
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
    },
)

PUMASI_CONFLICT_SELECT_RE = _fast_words(
    *SELECT_COMMON_WORDS, "할게요", "할게", "할래요", "할래", "하겠습니다", "로할게", "참여할게", "갈게",
)
PUMASI_CONFLICT_KEEP_RE = re.compile(r"기존|원래|먼저지원|먼저한|하던|그대로|유지")
PUMASI_CONFLICT_CHANGE_RE = re.compile(r"새|지금고른|방금고른|바꿀|바꿔|변경|교체")
PUMASI_CONFLICT_UNSURE_RE = re.compile(r"안|말고|아니|싫|별로")  # "새 거 말고" 처럼 뒤집는 말이 있으면 Jev 로
PUMASI_CONFLICT_BOTH_RE = re.compile(r"둘다|둘모두|두개다|두개모두|둘이다|전부|모두")  # [AI 추가] 261012
def parse_conflict(text: str) -> Optional[str]:  # 분명한 답이면 "keep" / "change" / "both", 아니면 None
    order = parse_order(text, PUMASI_CONFLICT_SELECT_RE)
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
        decision = None if mentions_task else parse_conflict(text)

        if decision:
            print(f"[품앗이] 일정 겹침 질문에 대한 답을 규칙으로 판단 (rule-based) -> {decision}")  # [AI 수정] 261021 [pumasi-fastpath] conflict -> {decision}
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

def connect_backend_pumasi_apply_conflict_node(state: AppState):  # (지원 충돌 상황에서) 품앗이 지원을 확정하면 백엔드로 전송하는 노드. 260924 수정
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
class DecideTime(BaseModel):  # [AI 추가] 261111 말한 시각을 나눈 값. "HH:MM" 계산은 코드(convert_to_24hour)가 한다
    period: Optional[Literal["새벽", "아침", "오전", "낮", "점심", "오후", "저녁", "밤"]] = None  # 말한 시간대 (안 말했으면 null)
    hour: int  # 말한 시 ("14시"처럼 말했으면 14)
    minute: int = 0  # 말한 분 ("반"이면 30)

def decide_time(c: DecideTime, start: Optional[str] = None) -> Optional[str]:  # [AI 추가] 261111 -> "HH:MM" (start: 끝 시각일 때 시작 시각)
    return convert_to_24hour(c.period, c.hour, c.minute, start)

class PumasiRequestInfo(BaseModel):  # [AI 수정] 261030 마감일 제외
    task: Optional[str] = None  # 할 일
    work_date: Optional[str] = None  # 품앗이 진행 날짜
    # [AI 수정] 261111 오전·오후·종일(time_slot_code·time_slot_label) 대신 말한 시각
    start_time: Optional[DecideTime] = None  # 시작 시각
    end_time: Optional[DecideTime] = None  # 끝나는 시각
    place: Optional[str] = None  # 진행할 장소
    headcount: Optional[int] = None  # 필요 인원수
    equipment: Optional[str] = None  # 필요 준비물
    stop: bool = False  # 모집 등록을 그만두겠다는 뜻이면 True

pumasi_request_info_model = model.with_structured_output(PumasiRequestInfo)

# [AI 수정] 261008 LLM PumasiRequestConfirmDecision -> Jev (모집 정보 추출 PumasiRequestInfo 는 GPT 유지)
PUMASI_REQUEST_CONFIRM_CHOICE = Choice(
    instructions="품앗이 모집 요청의 최종 내용을 화면에 보여주고 '모집 내용을 확인해 주세요. 잘못된 내용은 다시 고칠 수 있어요.'라고 안내한 뒤의 사용자 응답을 분류한다.",
    criteria={
        "confirm": "현재 내용 그대로 모집 요청을 등록한다. 예: 응, 그래, 그렇게 해, 등록해줘, 맞아",
        "reject": "모집 요청 자체를 하지 않는다. 예: 아니 됐어, 취소할래, 그만할게, 등록하지 말자",
        "modify": "현재 내용 중 일부를 바꾼다. 예: 장소를 바꿀래, 세 명 말고 두 명으로 해줘, 시간을 오후 2시부터로 바꿀래",  # [AI 수정] 261111 시각
        # [AI 추가] 261012 망설이는 말이 reject(모집 삭제)나 modify(GPT 호출)로 갈리던 문제 -> 요약을 다시 보여주고 사용자가 정하게 한다
        "hold": "아직 정하지 않았거나 잠깐 멈춘다. 등록·취소·수정 어느 쪽인지 분명하지 않다. 예: 잠깐, 응 아니 잠깐, 생각 좀 해볼게, 음, 다시 한번 볼게",
        # [AI 추가] 261012 상관없는 말이 등록(confirm)으로 분류돼 모집이 올라가던 문제
        "other": (
            "이 모집을 등록할지와 상관없는 다른 품앗이 요청이다. "
            "예: 품앗이 결과 알려줄게, 누가 왔는지 알려줄게, 품앗이 목록 보여줘, 다른 품앗이 지원할래, 지원한 거 취소할래"
        ),
    },
)

# # 모집 정보 답변: Python 으로 정해지는 값 # # [AI 추가] 261012
# 지금 묻는 항목(expected_field)에 대한 답이 명백한 값 + 맺음말뿐이면 GPT 없이 값을 정한다.
# 값 말고 다른 말이 남거나(장소·할 일·부정·'쯤' 같은 애매한 말) 값이 둘 이상이면 None -> Jev/GPT 로 넘긴다.
REQUEST_FIELD_LABELS = {  # 안내 문장용 (조사 포함)
    "work_date": "날짜가", 
    "start_time": "시작 시간이", "end_time": "끝나는 시간이",  # [AI 수정] 261111 time_slot -> start_time·end_time
    "place": "장소가", 
    "task": "할 일이", 
    "equipment": "준비물이", "headcount": "모집 인원이",
    "time_period": "오전인지 오후인지가",  # [AI 추가] 261113
}
REQUEST_TIME_FIELDS = ("start_time", "end_time")  # [AI 추가] 261111
REQUEST_DEFER_VALUES = {"place": "미정"}  # 나중에 알려주겠다고 하면 이 값으로 두고 넘어가는 항목 (나머지는 지금 정해야 한다)

# [AI 수정] 261111 「지금 바로 와줘」 처리(REQUEST_IMMEDIATE_RE) 삭제: 「지금 생각해 보니」도 걸렸다. 오늘 날짜는 check_request_values 가 막는다

def take_rule_date(text: str) -> Optional[tuple[Optional[datetime], str]]:  # [AI 추가] 261104
    """LLM은로 모집 정보를 뽑을 때도(「7일 마을회관 제초」) 날짜는 규칙대로 정할 말이면 (날짜 또는 None(없는 날짜), 안내용 말).
    「7일」처럼 일만 말했거나, 날짜와 요일을 같이 말한 경우(날짜 기준). 아니면 None (GPT 가 정한 날짜를 쓴다)."""
    found = find_request_date(answer_text(text), day_only=True)
    if found is None or not (found["day_only"] or found["weekday"] is not None):
        return None
    return found["day"], found["said"]

DATE_PICK_GUIDE = "날짜는 내일부터 고를 수 있어요."  # [AI 추가] 261104 화면(HelpRecruitScreen)의 문장과 같다

def work_date_notice(day, said: str) -> Optional[str]:  # [AI 추가] 261104 모집 날짜로 쓸 수 없으면 그 안내, 쓸 수 있으면 None
    today = now_kst().date()
    if day is None:
        return f"{said}은 없는 날짜예요. {DATE_PICK_GUIDE}"
    if day < today:
        return f"{korean_day(day.isoformat())}은 이미 지난 날짜예요. {DATE_PICK_GUIDE}"
    if day == today:
        return f"오늘은 모집할 수 없어요. {DATE_PICK_GUIDE}"
    return None

def parse_request_answer(text: str, expected_field: str, current: Optional[dict] = None) -> Optional[tuple[dict, Optional[str]]]:  # [AI 수정] 261112
    # 묻는 항목에 대한 명백한 답이면 (정한 값, 안내 문장) rule-based 방식으로 처리하기
    # 아니면 None (그때만 Jev/LLM).
    # current: 지금까지 모은 모집 값 (끝 시각만 말했을 때 시작 시각을 보고 오전·오후를 정한다)
    t = answer_text(text)

    if expected_field == "equipment":
        return ({"equipment": "없음"}, None) if REQUEST_EQUIPMENT_NONE_RE.fullmatch(fast_text(text)) else None

    values, notice = {}, None
    
    if expected_field == "work_date":  # 진행 날짜
        found = take_request_date(t, day_only=True)  # [AI 수정] 261104 「7일」도 받는다
        if found is None:
            return None
        day, t, said = found

        if day is None:
            notice = work_date_notice(day, said)  # [AI 수정] 261104 「…없는 날짜예요. 날짜는 내일부터 고를 수 있어요.」
        else:
            values["work_date"] = day.isoformat()
    elif expected_field in REQUEST_TIME_FIELDS:  # [AI 추가] 261112 진행시간 "(A부터 B까지"처럼 틀에 맞는 답만. 나머지는 LLM)
        found = take_time_answer(t, expected_field == "end_time")  # [AI 수정] 261113
        if found is None:
            return None
        said, t = found  # [AI 수정] 261113
        values, notice = time_values(said.get("start"), said.get("end"), (current or {}).get("start_time"))  # [AI 수정] 261113 애매하면 오전·오후를 묻는다
    elif expected_field == "time_period":  # [AI 추가] 261113 「오전 10시인가요, 오후 10시인가요?」에 대한 답
        values = take_period_answer(t, (current or {}).get("time_pending") or {})
        return None if values is None else values
    elif expected_field == "headcount":  # 인원 수
        found = take_request_headcount(t, expected=True)
        if found is None:
            return None
        values, t = found
    else:  # 장소, 할 일
        return None  # 장소·할 일은 LLM으로 뽑는다

    # 함께 말한 인원 ("10월 20일 두 명"). 시각이 섞이면 맺음말이 아니라서 아래에서 None -> LLM
    if expected_field != "headcount" and (found := take_request_headcount(t, expected=False)):
        values.update(found[0])
        t = found[1]

    rest = re.sub(r"[\-./:]", "", t)
    if REQUEST_NEGATION_RE.search(rest) or not REQUEST_ANSWER_TAIL_RE.fullmatch(rest):
        return None
    return values, notice

# # 오전·오후 되묻기 # # [AI 추가] 261113 FE 회신 261113
def time_values(start: Optional[dict], end: Optional[dict], current_start: Optional[str] = None) -> tuple[dict, Optional[str]]:
    """말한 시각 조각 -> (모집 값에 더할 값, 안내). 애매한 시작 시각은 time_pending 에 기억하고 check_request 가 먼저 묻는다.
    물어볼 시각이 없으면 time_pending 을 넣지 않는다 (기억한 것을 지울 때는 부르는 쪽이 None 을 넣는다)."""
    values, pending, notice = resolve_request_times(start, end, current_start)
    return ({**values, "time_pending": pending} if pending else values), notice

PERIOD_WORD_RE = re.compile(r"새벽|아침|오전|낮|점심|오후|저녁|밤")
def take_period_answer(t: str, pending: dict) -> Optional[tuple[dict, Optional[str]]]:
    """「오전」「저녁이요」「새벽」, 「저녁 7시」처럼 시간대를 붙여 다시 말한 시각 -> (모집 값, 안내). 못 알아들으면 None.
    말한 시간대가 모두 같은 시각이 되어야 한다 (「낮」「오후」 -> 둘 다 14시는 된다, 「오전 말고 오후」는 부정이라 안 된다)."""
    key = "start" if pending.get("start") else "end"
    said = pending.get(key)
    if not said or REQUEST_NEGATION_RE.search(t):
        return None
    clocks = list(CLOCK_RE.finditer(t))
    if clocks:  # 시각까지 다시 말함: 시간대를 붙인 시각 하나일 때만 (나머지는 LLM)
        if len(clocks) != 1 or not clocks[0].group("p"):
            return None
        said = clock_parts(clocks[0])
        words = [said["period"]]
    else:
        words = PERIOD_WORD_RE.findall(t)
    if not words or len({convert_to_24hour(w, said["hour"], said.get("minute", 0)) for w in words}) != 1:
        return None
    said = {**said, "period": words[0]}
    values, notice = time_values(said, pending.get("end")) if key == "start" else time_values(None, said)
    return {"time_pending": None, **values}, notice  # 기억한 시각은 지운다 (check_request_values 가 None 칸을 뺀다)

def request_date_check(text: str) -> Optional[dict]:  # [AI 추가] 261104 FE 요청: 02 확인 단계에서 날짜를 미리 확인
    """품앗이 모집 화면의 말에서 날짜를 미리 확인한다 (/api/ai/keywords 가 부른다). 확인할 것이 없으면 None.
    - 모집 날짜로 쓸 수 없음(없는 날·지난 날·오늘): {"confirm_text": 안내, "date_invalid": True}
    - 날짜와 요일이 다름(「7일 수요일」): {"confirm_text": "11월 7일은 토요일이에요. 맞나요?",
      "date_check": {"date": "2026-11-07", "said_weekday": "수요일", "weekday": "토요일"}}
      「응」이면 날짜 기준으로 정한다 (/ai/chat 도 find_request_date 로 날짜 기준)."""
    found = find_request_date(answer_text(text), day_only=True)
    if found is None:
        return None
    day = found["day"]
    if (notice := work_date_notice(day, found["said"])) is not None:
        return {"confirm_text": notice, "date_invalid": True}
    if found["weekday"] is not None and found["weekday"] != day.weekday():
        weekday = f"{WEEKDAYS[day.weekday()]}요일"
        return {
            "confirm_text": f"{korean_day(day.isoformat())}은 {weekday}이에요. 맞나요?",
            "date_check": {"date": day.isoformat(), "said_weekday": f"{WEEKDAYS[found['weekday']]}요일", "weekday": weekday},
        }
    return None

def check_request_values(request: dict) -> tuple[dict, Optional[str]]:  # [AI 수정] 261012
    """Rule-based 이든 LLM 이든 뽑은 값을 저장하기 전에 확인한다. 백엔드가 받지 않는 값은 비우고 이유를 알려 준다.
    - 작업 날짜: 실제 있는 날짜이고 내일 이후 (백엔드 규칙)
    - 모집 인원: 1명 이상
    """
    request = dict(request)
    notices = []
    today = now_kst().date().isoformat()

    if request.get("work_date"):
        raw = str(request["work_date"])
        work_date = valid_day(raw)
        if work_date is None:
            m = re.match(r"\d{4}-(\d{1,2})-(\d{1,2})", raw)
            notices.append(work_date_notice(None, f"{int(m.group(1))}월 {int(m.group(2))}일") if m else "날짜를 알아듣지 못했어요.")  # [AI 수정] 261104 뒤에 DATE_PICK_GUIDE
        elif work_date < today:
            notices.append(f"{korean_day(work_date)}은 이미 지난 날짜예요. 날짜는 내일부터 고를 수 있어요.")  # [AI 수정] 261104
        elif work_date == today:
            notices.append("오늘은 모집할 수 없어요. 날짜는 내일부터 고를 수 있어요.")  # [AI 수정] 261104

        if work_date is None or work_date <= today:
            request.pop("work_date")
        else:
            request["work_date"] = work_date

    if "headcount" in request and not (isinstance(request["headcount"], int) and request["headcount"] >= 1):
        request.pop("headcount")
        notices.append("모집 인원은 1명 이상으로 말씀해 주세요.")

    # [AI 추가] 261111 시작·끝 시각: "HH:MM" 으로 맞추고, 둘 다 있으면 서버용 time_slot 을 계산해 둔다
    for key in REQUEST_TIME_FIELDS:
        if key in request:
            minutes = clock_minutes(request[key])
            if minutes is None:
                request.pop(key)
            else:
                request[key] = clock_text(minutes)
    start, end = request.get("start_time"), request.get("end_time")
    if start and end and not valid_time_range(start, end):
        request.pop("end_time")
        end = None
        notices.append("끝나는 시간이 시작 시간과 같거나 더 빨라요.")
    if start and end:
        request["time_slot"] = time_slot_for_range(start, end)
    else:
        request.pop("time_slot", None)

    if not request.get("time_pending"):  # [AI 추가] 261113 물어볼 시각이 없으면 칸을 남기지 않는다
        request.pop("time_pending", None)

    return request, " ".join(notices) or None

# 묻는 항목에 대한 답의 성격 (Jev). 값 자체는 Python 또는 GPT 가 뽑는다 [AI 추가] 261012
PUMASI_SLOT_ANSWER_CHOICE = Choice(
    instructions=(
        "품앗이 모집 글을 만드는 중에 키오스크가 expected_field 항목을 물었고, user_message 는 그에 대한 어르신의 답이다. "
        "항목: work_date=작업 날짜, start_time=시작 시각, end_time=끝나는 시각, place=장소, task=할 일, equipment=준비물, "  # [AI 수정] 261111
        "headcount=모집 인원, time_period=방금 말한 시각이 오전인지 오후인지(낮인지 밤인지). 답이 어떤 성격인지 하나만 고른다."  # [AI 수정] 261113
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

def pumasi_request_node(state: AppState):  # 품앗이 신청 노드
    text = state.get("user_message", "").strip()

    # [백엔드 수정] 비회원(본인 확인 전)은 품앗이 모집을 등록할 수 없다 (회원 전용)
    if not state.get("member_id"):
        return {
            "response": "품앗이 모집은 본인 확인을 하신 뒤에 할 수 있어요.",
            "action": "PUMASI_REQUEST_MEMBER_ONLY",
            "pumasi_request_state": None,
            "pumasi_missing_fields": [],  # [AI 수정] 261024 None -> []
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
    modifying = state.get("action") == "pumasi_request_confirm" and state.get("pumasi_confirm") == "modify"  # [AI 수정] 261023 pumasi_confirm -> pumasi_request_confirm
    if state.get("action") == "pumasi_request_confirm" and not modifying:  # [AI 수정] 261023 pumasi_confirm -> pumasi_request_confirm
        if state.get("pumasi_confirm") == "reject":
            return stopped

        # 망설임(hold): GPT 없이 요약을 다시 보여주고 등록·수정·그만두기를 사용자가 정하게 한다 [AI 추가] 261012
        # (pumasi_confirm 을 비우면 check_request -> confirm_pumasi_request 가 요약을 다시 보여주고 답을 기다린다)
        if state.get("pumasi_confirm") == "hold":
            return {
                "action": "pumasi_request_confirm",  # [AI 수정] 261023 pumasi_confirm -> pumasi_request_confirm
                "pumasi_confirm": None,
                "pumasi_request_notice": "네, 천천히 확인해 보세요. 이대로 올릴지, 바꿀 곳이 있는지, 그만둘지 말씀해 주세요."
            }

        return {
            "action": "pumasi_request_confirm"  # [AI 수정] 261023 pumasi_confirm -> pumasi_request_confirm
        }

    current_request = state.get("pumasi_request_state") or {}

    # 현재 질문 중인 missing field
    # [AI 수정] 261024 등록 완료·실패·비회원 안내 뒤에는 None 으로 남아 있어 다음 모집에서 join 이 깨졌다 (AI-T-006)
    missing_fields = state.get("pumasi_missing_fields") or []
    expected_field = missing_fields[0] if missing_fields else None

    collecting = state.get("action") == "PUMASI_REQUEST_COLLECTING"

    # 모집 시작 발화에 모집 정보가 하나도 없으면 GPT 없이 바로 빠진 항목을 묻는다 ("품앗이 사람 모집해줘") [AI 추가] 261012
    # 정보를 모으는 중(질문에 대한 답)에는 짧은 답도 값이므로 여기서 거르지 않는다
    if not collecting and not modifying and not has_request_slot_cue(text):
        print("[품앗이] 모집 요청에 정보 없음 -> 빠진 항목 바로 질문 (rule-based)")  # [AI 수정] 261021 [pumasi-fastpath] request start without slot (extraction skipped)
        return collecting_result(current_request)

    # 항목을 묻는 중: 명백한 값은 Python -> 답의 성격은 Jev -> 값 추출이 필요할 때만 GPT [AI 추가] 261012
    disposition = None
    if collecting and expected_field:
        fast = parse_request_answer(text, expected_field, current_request)
        if fast is not None:
            values, notice = fast
            print(f"[품앗이] 모집 정보 답변을 규칙으로 해석 (rule-based): {expected_field} -> {values}")  # [AI 수정] 261021 [pumasi-fastpath] request answer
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

        # [AI 수정] 261016 OTHER 여도 바로 다시 묻지 않는다. 날짜를 물었는데 "콩 수확할거야"처럼 다른 항목만 답하면
        # Jev 가 OTHER 로 보는 일이 많아(확률 0.4~0.6) 그 값이 버려졌다. GPT 로 한 번 뽑아 보고, 뽑힌 게 없으면 다시 묻는다.
        # (다른 품앗이 기능 요청인 OTHER 는 pumasi_node 가 이미 그 기능으로 보냈다)
        if disposition == "OTHER" and is_request_no_value(text):  # "그대로 등록해" 처럼 값이 없는 말뿐: GPT 없이 다시 묻는다
            return collecting_result(current_request)

        # [AI 추가] 261113 오전·오후를 물었는데 알아듣지 못함: 시각을 다시 말한 게 아니면 GPT 없이 「오전이면 '오전'…」 안내 후 다시 묻는다
        pending = current_request.get("time_pending") or {}
        if expected_field == "time_period" and not CLOCK_RE.search(answer_text(text)):
            return collecting_result(current_request, period_retry_notice(pending.get("start") or pending.get("end")))

    # 최종 확인에서 고치겠다고 함: "두 명으로 해줘", "모레로 바꿔줘" 처럼 새 값 하나가 명백하면 Python 으로 [AI 추가] 261012
    # ("세 명 말고 두 명", "장소를 마을회관으로" 처럼 부정·자유로운 값이 섞이면 아래 LLM)
    if modifying:
        for field in ("work_date", "start_time", "headcount"):  # [AI 수정] 261112 시각도 틀에 맞으면 규칙
            if (fast := parse_request_answer(text, field, current_request)) is not None:
                values, notice = fast
                print(f"[품앗이] 최종 확인에서 고친 값을 규칙으로 반영 (rule-based): {field} -> {values}")  # [AI 수정] 261021 [pumasi-fastpath] modify
                if not values.get("time_pending"):  # [AI 수정] 261113 오전·오후를 물어야 하면 아직 바꾼 게 아니다
                    notice = notice or "말씀하신 대로 바꿨어요."
                return {**collecting_result({**current_request, **values}, notice), "pumasi_confirm": None}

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
    else:  # [AI 수정] 261016 묻는 항목은 모호한 짧은 답을 해석할 때만 쓴다 ("그 항목으로 우선 해석" 지시 때문에 다른 항목 값이 버려졌다)
        extraction_input = f"""
{today_line()}
아직 정해지지 않은 항목: {", ".join(missing_fields) or "없음"}
지금 물어본 항목: {expected_field or "없음"}

사용자 응답:
{text}

사용자 응답에 들어 있는 모집 정보를 모든 항목에 대해 추출하라.
물어본 항목의 값이 응답에 없더라도 다른 항목의 값이 있으면 그것을 추출한다.
'지금 물어본 항목'은 "3", "그날", "우리 집"처럼 짧아서 어느 항목인지 모호한 답을 해석할 때만 참고한다.
응답에서 말하지 않은 항목은 null 로 둔다.
"""

    # [AI 추가] 261125 "우리 집", "내 집 앞"처럼 자기 집을 장소로 말하면 화면에 누구 집인지 보이게 이름을 넣는다 (뜻 판단은 LLM)
    if my_name := fetch_my_display_name():
        extraction_input += (
            f"\n사용자 이름: {my_name}\n"
            f"사용자가 자기 집을 장소로 말하면(예: 우리 집, 울 집, 내 집 앞) place 에 이름을 넣어 쓴다. "
            f"집의 어디인지 따로 말하지 않았으면 '집 앞'으로 쓴다. "
            f"예: \"우리 집\", \"우리 집에서\" -> \"{my_name}의 집 앞\", \"우리 집 마당\" -> \"{my_name}의 집 마당\". "
            f"다른 사람의 집(예: 이장님 댁)은 그대로 둔다.\n"
        )

    extracted = pumasi_request_info_model.invoke([
        SystemMessage(content=PUMASI_REQUEST_INFO_SYSTEM),
        HumanMessage(content=extraction_input)
    ])

    if extracted.stop:
        return stopped

    updated_request = current_request.copy()

    # [AI 수정] 261111 time_slot_code -> start_time·end_time. LLM이 나눈 시간대·시·분을 convert_to_24hour 함수가 "HH:MM" 으로 바꾼다
    # [AI 수정] 261113 시작 시각에 시간대가 없고 1~12시면 정하지 않고 오전·오후를 묻는다 (time_values -> resolve_request_times)
    time_notice = None
    if extracted.start_time or extracted.end_time:
        values, time_notice = time_values(
            extracted.start_time.model_dump() if extracted.start_time else None,
            extracted.end_time.model_dump() if extracted.end_time else None,
            updated_request.get("start_time"),
        )
        updated_request.update(values)
        if not values.get("time_pending"):
            updated_request.pop("time_pending", None)

    if extracted.place:
        updated_request["place"] = extracted.place

    if extracted.task:
        updated_request["task"] = extracted.task

    if extracted.equipment:
        updated_request["equipment"] = extracted.equipment

    if extracted.headcount is not None:
        updated_request["headcount"] = extracted.headcount

    if extracted.work_date:
        updated_request["work_date"] = extracted.work_date

    notice = time_notice  # [AI 수정] 261113 None -> 끝 시각을 다시 물어야 하면 그 안내

    # [AI 추가] 261104 「7일」처럼 일만 말한 날짜, 날짜와 요일을 같이 말한 날짜(날짜 기준)는 GPT 가 고른 날짜 대신 규칙으로 정한다
    if (rule_date := take_rule_date(text)) is not None:
        day, said = rule_date
        if day is None:
            updated_request.pop("work_date", None)
            if current_request.get("work_date"):
                updated_request["work_date"] = current_request["work_date"]
            notice = work_date_notice(day, said)
        else:
            updated_request["work_date"] = day.isoformat()

    # 날짜를 물었는데 날짜로 정하지 못함 (명절·장날처럼 달력이 있어야 아는 날 등) -> 추측하지 않고 다시 묻는다 [AI 추가] 261012
    if expected_field == "work_date" and updated_request == current_request and disposition != "OTHER" and notice is None:  # [AI 수정] 261104 없는 날짜 안내가 있으면 그대로 둔다
        notice = "몇 월 며칠인지 날짜로 말씀해 주세요."

    # 시간을 물었는데 시각을 못 정함 (「오전에」처럼 시각 없이 말함) -> 몇 시인지 다시 묻는다 [AI 추가] 261111
    elif expected_field in REQUEST_TIME_FIELDS and updated_request == current_request and disposition != "OTHER" and notice is None:
        notice = "몇 시인지 시각으로 말씀해 주세요."

    if modifying:  # 고친 내용으로 다시 확인받는다 (check_request -> 빠진 값이 없으면 confirm_pumasi_request 가 요약을 다시 보여준다)
        if notice is None and not updated_request.get("time_pending"):  # [AI 수정] 261113 오전·오후를 물어야 하면 그 질문만
            notice = (
                "말씀하신 대로 바꿨어요." if updated_request != current_request
                else "무엇을 어떻게 바꿀지 말씀해 주세요. 예: '두 명으로', '장소는 마을회관으로'"
            )
        return {**collecting_result(updated_request, notice), "pumasi_confirm": None}

    return collecting_result(updated_request, notice)

def route_after_pumasi_request(state: AppState):  # (라우팅 함수) 
    # [백엔드 수정] 비회원(본인 확인 전)이면 안내 후 종료
    if state.get("action") == "PUMASI_REQUEST_MEMBER_ONLY":
        return "end"

    # 모집 등록을 중간에 그만두면 안내 후 종료
    if state.get("action") == "PUMASI_REQUEST_STOPPED":
        return "end"

    if (state.get("action") == "pumasi_request_confirm" and state.get("pumasi_confirm") is not None):  # [AI 수정] 261023 pumasi_confirm -> pumasi_request_confirm
        return "confirm"

    return "check"

def check_request_node(state: AppState):  # 
    request = state.get("pumasi_request_state") or {}  # [AI 수정] 261024 None 으로 남아 있을 수 있다

    # [AI 수정] 261030 지원 마감은 묻지 않는다 ("apply_deadline_at" 삭제). 초안(HelpSlots)과 화면에 칸이 없고, 백엔드가 작업일 전날 18:00 으로 정한다
    required_fields = [  # 순서대로 배치해야
        "task",  # 할 일
        "work_date",  # 진행 날짜
        "start_time", "end_time",  # 시간 "HH:MM" [AI 수정] 261111 time_slot(오전/오후/종일) -> 시작·끝 시각
        "place",  # 진행 장소
        "headcount",  # 필요 인원 수
        "equipment",  # 준비물
    ]

    missing_fields = [
        field
        for field in required_fields
        if not request.get(field)
    ]
    if request.get("time_pending"):  # [AI 추가] 261113 오전·오후를 물어야 할 시각이 있으면 다른 항목보다 먼저 (최종 확인에서 고칠 때도)
        missing_fields.insert(0, "time_period")

    return {
        "pumasi_missing_fields": missing_fields
    }

def check_request_required_fields(state: AppState):  # (라우팅 함수) 정보가 충분한지 불충분한지 결정
    missing_fields = state.get("pumasi_missing_fields") or []  # [AI 수정] 261024

    if missing_fields:
        return "missing"

    return "enough"

PUMASI_REQUEST_CONFIRM_GUIDE = "모집 내용을 확인해 주세요. 잘못된 내용은 다시 고칠 수 있어요."
def confirm_pumasi_request_node(state: AppState):  # 사용자에게 품앗이 지원 최종 확정을 확인받는 노드
    # [AI 수정] 261030 내용은 E-04 화면에 있다. 화면 안내와 같은 문장만 말한다 (공용 화면이라 내용·이름을 소리로 읽지 않는다)
    notice = state.get("pumasi_request_notice")
    response = f"{notice}\n{PUMASI_REQUEST_CONFIRM_GUIDE}" if notice else PUMASI_REQUEST_CONFIRM_GUIDE

    return {
        "response": response,
        "action": "pumasi_request_confirm",  # [AI 수정] 261023 pumasi_confirm -> pumasi_request_confirm
        "pumasi_request_notice": None
    }

def route_confirm_pumasi_request(state: AppState):  # (라우팅 함수) 사용자가 품앗이 지원을 최종 확정할지 말지 결정
    # 최종 승인: connect_backend 노드로
    # 수정/거절: pumasi 노드로 복귀

    decision = state.get("pumasi_confirm")
    print("[품앗이] 사용자 최종 검토 (LangGraph 라우팅)")

    if decision == "confirm":
        return "confirm"

    if decision in ["reject", "modify"]:
        return "reject"

    return "wait"

def pumasi_request_missing_node(state: AppState):  # 품앗이 신청에서 빼먹은 정보가 있는지 확인하는 노드
    missing_fields = state.get("pumasi_missing_fields") or []  # [AI 수정] 261024

    if not missing_fields:
        return {
            "response": "필요한 품앗이 모집 정보가 모두 확인되었습니다.",
            "action": "PUMASI_REQUEST_COLLECTED"  # PUMASI_REQUEST_COLLECTED -> pumasi_request_confirm 교체 제안
        }

    field = missing_fields[0]

    question_map = {
        "work_date": "품앗이는 언제 진행하실 건가요?",
        "start_time": "품앗이는 몇 시부터 몇 시까지 하실 건가요?",  # [AI 수정] 261111 FE 요청 ④ 오전·오후 질문 -> 시각
        "end_time": "몇 시까지 하실 건가요?",
        "place": "품앗이를 어디에서 진행하실 건가요?",
        "task": "어떤 일을 도와줄 사람을 모집하시나요?",
        "equipment": "필요한 도구나 준비물이 있나요? 없으면 '없음'이라고 말씀해 주세요.",
        "headcount": "몇 명을 모집하시나요?"
    }  # [AI 수정] 261030 "apply_deadline_at": "품앗이 지원은 언제까지 받을까요?" 제거

    question = question_map.get(
        field,
        "품앗이 모집에 필요한 정보를 더 말씀해 주세요."
    )
    if field == "time_period":  # [AI 추가] 261113 「오전 10시인가요, 오후 10시인가요?」
        pending = (state.get("pumasi_request_state") or {}).get("time_pending") or {}
        question = period_question(pending.get("start") or pending.get("end"))
    notice = state.get("pumasi_request_notice")  # 이번 답을 받지 못한 이유 등 ("날짜는 내일부터 고를 수 있어요.") [AI 추가] 261012, [AI 수정] 261104

    return {
        "response": f"{notice}\n{question}" if notice else question,
        "action": "PUMASI_REQUEST_COLLECTING",
        "pumasi_request_notice": None
    }

def connect_backend_pumasi_request_node(state: AppState):  # 품앗이 신청을 확정하면 백엔드로 보내는 노드
    request = state.get("pumasi_request_state") or {}

    # [백엔드 수정] 회원 전용 등 백엔드 오류는 안내 문장으로 응답하고 입력 중이던 상태를 정리한다
    try:
        result = create_pumasi_request(request)
    except BackendUserError as e:
        return {
            "response": e.message,
            "action": "PUMASI_REQUEST_FAILED",
            "pumasi_request_state": None,
            "pumasi_missing_fields": [],  # [AI 수정] 261024 None -> []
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
        "pumasi_missing_fields": [],  # [AI 수정] 261024 None -> []
        "pumasi_confirm": None
    }


# # 품앗이 지원 취소 # # (260928)
# 흐름 (턴마다 START 에서 다시 시작하므로 action 으로 단계를 이어간다)
# 1턴: "지원한거 취소할래" -> pumasi_cancel (지원 중인 품앗이 목록 표시, action=pumasi_cancel_selection)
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

def my_cancelable_applications(member_id: str) -> dict:  # 취소할 수 있는 내 지원 = 지원 완료(APPLIED) 상태이고 작업일이 아직 지나지 않은 것.
    result = fetch_my_pumasi_application_list(member_id)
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

def parse_fast_cancel_target(text: str, cancel_list: list[dict], selecting: bool) -> Optional[PumasiCancelSelectDecision]:
    """규칙으로 정해지면 결과를, 정해지지 않으면 None (그때만 GPT). [AI 추가] 261008
    selecting: 목록을 보여준 뒤 고르는 단계 (이때만 '됐어' 를 취소 중단으로 본다)"""
    order = parse_order(text, PUMASI_FAST_CANCEL_SELECT_RE)

    # 1) 취소 자체를 그만두는 말
    if selecting and order is None and CANCEL_STOP_RE.search(fast_text(text)):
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
        print("[품앗이] 취소할 품앗이를 규칙으로 선택 (GPT 생략, rule-based)", fast.model_dump())  # [AI 수정] 261021 [pumasi-fastpath] cancel target
        return fast

    # 5) 그래도 어느 항목인지 애매할 때만 GPT 의미 매칭
    task_list = "\n".join(
        f"{i}. {item['help_request_id']}: {item['task']} / {item['work_date']} / "
        f"{pumasi_time_words(item)} / {item['place']}"  # [AI 수정] 261120 item['time_slot']['label'] -> pumasi_time_words(item): LLM 후보 목록에도 화면과 같은 시각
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
    if action == "pumasi_cancel_selection":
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
                "action": "pumasi_cancel_selection"  # [AI 수정] 261019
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
            f"{pumasi_time_words(item)} / "  # [AI 수정] 261120 item['time_slot']['label'] -> pumasi_time_words(item): 시각이 있으면 「오전 9시 ~ 오전 11시」, 없으면 오전/오후/종일
            f"{item['place']}"
        )
    lines.append("어떤 품앗이 지원을 취소하시겠어요?")

    return {
        "pumasi_cancel_list": cancel_list,
        "selected_pumasi_cancel": None,
        "response": "\n".join(lines),
        "action": "pumasi_cancel_selection"  # [AI 수정] 261019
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
            f"시간: {pumasi_time_words(selected)}\n"  # [AI 수정] 261120 time_slot 이름표 -> 시작·끝 시각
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