import re
import json
import requests
from typing import Literal, Optional
from pydantic import BaseModel, Field

from app.core.config import settings
from app.ai.state import AppState
from app.ai.llm import model
from app.ai.services.notice_service import (
    fetch_notice_list,
    fetch_notice_detail,
)
from app.ai.services.backend_client import BackendUserError  # [AI 추가] 260925


class VillageDecision(BaseModel):
    intent: Literal["NOTICE_BROWSE", "NOTICE_QUESTION"]  # 공지 목록, 특정 공지에 대한 질문
    notice_id: Optional[str] = Field(
        default=None,
        description=(
            "현재 제공된 공지 목록 중 사용자가 선택하거나 질문한 공지의 noticeId. "
            "특정 공지가 식별되지 않으면 null"
        ),
    )
    question: Optional[str] = None

village_router_model = model.with_structured_output(VillageDecision)

def build_notice_catalog(notice_list: list[dict]) -> str:
    if not notice_list:
        return "현재 조회된 공지가 없습니다."

    return "\n".join(
        f'{i+1}. {n["noticeId"]}: '
        f'{n.get("title", "")} - {n.get("summary", "")}'
        for i, n in enumerate(notice_list)
    )

def validate_notice_id(notice_id: Optional[str], notice_list: list[dict]) -> Optional[str]:
    if not notice_id:
        return None

    valid_ids = {
        notice["noticeId"]
        for notice in notice_list
    }

    if notice_id in valid_ids:
        return notice_id

    return None

def resolve_notice_by_order(text: str, notice_list: list[dict]) -> Optional[str]:
    normalized = text.replace(" ", "")

    # 1) 숫자형 표현: "3번", "27번째", "103번 공지"
    match = re.search(r"(\d+)(?:번|번째)", normalized)

    if match:
        order = int(match.group(1))
        index = order - 1

        if 0 <= index < len(notice_list):
            return notice_list[index]["noticeId"]

        return None

    # 2) 자주 쓰는 한글 서수 표현만 보조
    korean_ordinals = {
        "첫번째": 1, "첫째": 1,
        "두번째": 2, "둘째": 2,
        "세번째": 3, "셋째": 3,
        "네번째": 4, "넷째": 4,
    }

    for expression, order in korean_ordinals.items():
        if expression in normalized:
            index = order - 1

            if 0 <= index < len(notice_list):
                return notice_list[index]["noticeId"]

    return None

VILLAGE_ROUTER_SYSTEM = '''
너는 마을정보 전문 에이전트다.

사용자 발화를 아래 의도 중 하나로 분류한다.

NOTICE_BROWSE:
- 마을 소식이나 공지 목록을 보고 싶어 함
- 예: "마을 소식 보여줘", "요즘 뭐 있어?"

NOTICE_QUESTION:
- 현재 공지 목록에서 특정 공지를 선택함
- 특정 공지의 내용을 자세히 보고 싶어 함
- 특정 공지에 대해 질문함 (후속 질문 포함)
- 예: "누가 받을 수 있어?", "언제까지야?", "어디에서 해?", "첫 번째 거", "난방비 지원 보여줘", "얼마고?"

규칙:
- 현재 공지 목록은 사용자 메시지와 함께 별도로 제공된다.
- notice_id는 반드시 제공된 현재 공지 목록 안에 존재하는 ID만 선택한다.
- 특정 공지가 명확하면 반드시 그 공지의 noticeId를 반환한다.
- 특정 공지에 대한 짧은 후속 질문을 하면 해당 공지의 noticeId를 유지한다.
- 사용자가 구체적인 질문을 하면 question에 그 질문을 그대로 넣는다.
'''

def village_info_agent_node(state: AppState):
    text = state.get("user_message", "")
    current_notice_id = state.get("current_notice_id")

    # 현재 State에 저장된 공지 목록
    notice_list = state.get("notice_list", [])

    # 아직 목록이 없다면 Backend/Mock에서 가져옴
    if not notice_list:
        # # [백엔드 수정] 백엔드 공지 API 는 세션이 필요해서 session_id / session_token 을 함께 전달
        # notice_list = fetch_notice_list(
        #     state.get("session_id"), state.get("session_token")
        # )
        # [AI 수정] 260925 
        try:
            notice_list = fetch_notice_list(
                state.get("session_id"),
                state.get("session_token")
            )

        except BackendUserError as e:
            return {
                "response": e.message,
                "action": "NOTICE_API_ERROR",
                "notice_list": [],
            }

        except requests.RequestException:
            return {
                "response": "마을 소식을 불러오는 중 문제가 생겼어요. 잠시 후 다시 이용해 주세요.",
                "action": "NOTICE_API_ERROR",
                "notice_list": [],
            }
        

    notice_catalog = build_notice_catalog(notice_list)

    decision = village_router_model.invoke([
        {
            "role": "system",
            "content": VILLAGE_ROUTER_SYSTEM
        },
        {
            "role": "user",
            "content": f"""
현재 공지 목록:
{notice_catalog}

현재 선택된 공지 ID:
{current_notice_id or "없음"}

사용자 발화:
{text}
"""
        },
    ])

    # 1. LLM이 반환한 ID가 실제 목록에 있는지 확인
    resolved = validate_notice_id(
        decision.notice_id,
        notice_list
    )

    # 2. "첫 번째", "2번" 같은 표현은
    #    실제 현재 목록 index 기준으로 보조 처리
    if not resolved:
        resolved = resolve_notice_by_order(
            text,
            notice_list
        )

    # 3. 후속 질문이고 새 공지가 지정되지 않았다면
    #    현재 보고 있던 공지를 그대로 유지
    if (
        decision.intent == "NOTICE_QUESTION"
        and not resolved
    ):
        resolved = current_notice_id

    return {
        "notice_list": notice_list,
        "village_intent": decision.intent,
        "current_notice_id": resolved or current_notice_id,
        "question": decision.question or text,
    }

def route_village_info(state: AppState):
    return state["village_intent"]


# NOTICE_BROWSE : 마을 공지 목록을 보여달라는 요청
def browse_notices_node(state: AppState):
    notices = state.get("notice_list", [])

    if not notices:
        # # [백엔드 수정] 세션 정보 전달 (백엔드 공지 API 인증용)
        # notices = fetch_notice_list(
        #     state.get("session_id"), state.get("session_token")
        # )
        # [AI 수정] 260925
        try:
            notices = fetch_notice_list(
                state.get("session_id"),
                state.get("session_token")
            )

        except BackendUserError as e:
            return {
                "action": "NOTICE_API_ERROR",
                "response": e.message,
                "notice_list": [],
            }

        except requests.RequestException:
            return {
                "action": "NOTICE_API_ERROR",
                "response": "마을 소식을 불러오는 중 문제가 생겼어요. 잠시 후 다시 이용해 주세요.",
                "notice_list": [],
            }

    lines = ["현재 등록된 마을 소식이에요."]

    for i, n in enumerate(notices, 1):
        lines.append(
            f'{i}. {n.get("title", "")} — '
            f'{n.get("summary", "")}'
        )

    lines.append("궁금한 소식을 말씀해 주세요.")

    return {
        "notice_list": notices,
        "action": "OPEN_NOTICE_LIST",
        "notice_context": {"items": notices},
        "response": "\n".join(lines),
    }


# NOTICE_QUESTION : 특정 공지에 대한 질문
RAG_SYSTEM = '''
너는 농촌 고령자에게 마을 공지를 설명하는 안내 에이전트다.

반드시 아래 [공지 근거]에 있는 정보만 사용한다.
근거에 없는 사실은 추측하거나 일반상식으로 보충하지 않는다.
근거에 없으면 "현재 등록된 마을정보에서는 확인하기 어려워요."라고 답한다.

답변 규칙:
- 먼저 질문에 직접 답한다.
- 짧고 쉬운 한국어를 사용한다.
- 중요한 날짜, 금액, 장소, 대상은 정확히 말한다.
- 불필요하게 장황하게 설명하지 않는다.

중요:
- 현재 선택된 공지는 이미 시스템에서 결정되어 있다.
- 사용자의 표현에 '첫 번째', '두 번째', '3번' 등이 있어도 그것을 새로운 의미로 재해석하지 말고, 현재 선택된 공지에 대한 질문으로 이해하라.
- 반드시 제공된 공지 근거만 사용한다.
- 근거에 없는 내용은 추측하지 않는다.
'''

# [백엔드 수정] session_id / session_token 인자 추가 (백엔드 공지 API 인증용, 기본값 None 이라 기존 호출과 호환)
def ask_notice_question(
    notice_id: str,
    question: str,
    session_id: str | None = None,
    session_token: str | None = None,
) -> dict:  # 모의 데이터 사용
    notice = fetch_notice_detail(notice_id, session_id, session_token)

    if notice is None:
        return {
            "answer": None,
            "error": "NOTICE_NOT_FOUND",
        }

    answer = model.invoke([
        {
            "role": "system",
            "content": RAG_SYSTEM,
        },
        {
            "role": "user",
            "content": (
                f"현재 선택된 공지 ID: {notice_id}\n"
                f"현재 선택된 공지:\n"
                f"{json.dumps(notice, ensure_ascii=False, indent=2)}\n\n"
                f"사용자 질문:\n{question}"
            ),
        },
    ])

    return {
        "noticeId": notice_id,
        "question": question,
        "answer": answer.content,
    }

def question_notice_node(state: AppState):
    notice_id = state.get("current_notice_id")
    question = state.get("question") or state.get("user_message", "")

    if not notice_id:
        return {
            "action": "ASK_NOTICE_SELECTION",
            "response": "어떤 마을 소식에 대해 물으시는지 먼저 골라 주세요.",
        }

    # [AI 수정] 260925
    try:
        result = ask_notice_question(
            notice_id,
            question,
            state.get("session_id"),      # [백엔드 수정]
            state.get("session_token"),   # [백엔드 수정]
        )
    
    except BackendUserError as e:
        return {
            "action": "NOTICE_API_ERROR",
            "response": e.message,
        }

    except requests.RequestException:
        return {
            "action": "NOTICE_API_ERROR",
            "response": "공지 내용을 확인하는 중 문제가 생겼어요. 잠시 후 다시 이용해 주세요.",
        }

    if result.get("error"):
        return {
            "action": "ASK_NOTICE_SELECTION",
            "response": "해당 마을 소식을 찾지 못했어요.",
        }

    return {
        "action": "SHOW_NOTICE_ANSWER",
        "response": result["answer"],
        # "notice_context": notice,
        # "response": f'{notice["title"]} 공지예요. {field_text}. 더 궁금한 내용을 물어보세요.',
    }
