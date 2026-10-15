import json
import re
from typing import Literal, Optional
from pydantic import BaseModel
from datetime import datetime, timedelta
import requests
from langchain_core.messages import SystemMessage, HumanMessage
from langchain_typesafe import Choice, TypeSafeClassifier  # [AI 추가] 261008

from app.ai.state import AppState
from app.core.config import settings
from app.core.time import KST, now_kst
from app.ai.llm import model
from app.ai.services.backend_client import BackendUserError, auth_headers, check_response
from app.ai.services.member_request_service import (  # [AI 추가] 261015
    create_info_change_request, 
    fetch_welfare_programs, 
    info_change_end, summary_question,
    INFO_CHANGE_TOPIC_LABELS,
)
from app.ai.services.list_filter import (  # 목록 검색 공통 도구 [AI 추가] 260929
    compact, describe_date_range, in_date_range, korean_day, normalize_date_range, today_line, valid_day,
)


# # 회원 요청 닫힌 선택지 분류 (Jev) # # [AI 추가] 261014
member_request_classifier = TypeSafeClassifier()

MEMBER_REQUEST_ROUTE_CHOICE = Choice(
    instructions=(
        "농촌 고령자용 키오스크의 회원 요청 기능에서 사용자 발화를 어느 세부 기능으로 보낼지 하나만 고른다."
    ),
    criteria={
        "CHANGE_REQUEST": (
            "본인 정보가 바뀌었거나 틀려서 고쳐 달라는 요청 "
            "(예: 전화번호가 바뀌었어, 이사했어, 내 정보 고쳐줘, 주소가 틀렸어)."
        ),
        "FEEDBACK": (
            "품앗이나 장터를 이용하고 나서 남기는 불만·건의·후기 "
            "(예: 품앗이 온 사람이 일을 대충 했어, 장터 물건이 상했더라, 이런 게 있으면 좋겠어)."
        ),
    },
)

def classify_member_request_choice(tag: str, choice: Choice, state: dict) -> str:  # [AI 추가] 261015
    decision = member_request_classifier.invoke({"state": state, "questions": {tag: choice}})
    answer = decision.choices[tag]
    print(f"[member_request-jev] {tag} ->", {"choice": answer.choice, "confidence": answer.confidence})
    return answer.choice


# # 사용자 요청 # #
# 사용자 요청 노드
def member_request_node(state: AppState):
    text = state.get("user_message", "").strip()

    # 정보 수정 요청 진행 중: 다음 발화는 그 질문에 대한 답이므로 다시 분류하지 않는다 [AI 추가] 261015
    if state.get("action") in INFO_CHANGE_STEPS:
        return {
            "member_request_intent": "CHANGE_REQUEST",
            "active_flow": "member_request",
        }

    decision = member_request_classifier.invoke(
        {
            "state": {"user_message": text},
            "questions": {"route": MEMBER_REQUEST_ROUTE_CHOICE},
        }
    )
    answer = decision.choices["route"]
    print("[member_request-jev] route ->", {"choice": answer.choice, "confidence": answer.confidence})

    return {
        "member_request_intent": answer.choice,
        "active_flow": "member_request",
    }

def route_member_request(state: AppState):  # (라우팅 함수) CHANGE_REQUEST, FEEDBACK
    return state.get("member_request_intent")


# # 정보 수정 # # [AI 수정] 261015
# AI 는 회원 정보를 직접 고치지 않고, 지자체 담당자에게 넘길 요청만 접수한다 (API-MBR-07 POST /api/me/info-change-requests).
# 흐름 (턴마다 START 에서 다시 시작하므로 action 으로 단계를 이어간다)
# 1턴: "내 정보가 바뀐 것 같아" -> info_change_request -> topic_selection (주제 질문, action=INFO_CHANGE_TOPIC)
#       첫 발화에 주제가 드러나면("소득이 줄었어") 주제 질문을 건너뛰고 바로 내용을 묻는다.
# 2턴: "소득" -> topic_selection (무엇을 고칠지 질문, action=INFO_CHANGE_DETAIL)
# 3턴: "작년에 일을 그만둬서..." -> change_detail -> change_summary (요약 + "맞나요?", action=info_change_confirm)
# 4턴: "맞아" -> change_confirm -> connect_backend_info_change ("담당자가 확인하고 연락드려요.")
#       "아들이 아니라 딸이야" -> change_confirm -> change_summary (고친 내용으로 다시 요약)
#       "아니" -> change_confirm (어디가 다른지 다시 묻는다, action=INFO_CHANGE_DETAIL)
INFO_CHANGE_STEPS = {  # 답을 기다리는 action -> 다음 턴에 갈 단계
    "INFO_CHANGE_TOPIC": "topic",
    "INFO_CHANGE_DETAIL": "detail",
    "info_change_confirm": "confirm",
}

INFO_CHANGE_TOPIC_QUESTION = "어떤 정보가 바뀌었나요? 가구, 소득, 지원, 주거, 농업, 보호, 기타 중에서 말씀해 주세요."
INFO_CHANGE_DONE = "담당자가 확인하고 연락드려요."
INFO_CHANGE_STOPPED = "네, 정보 수정 요청은 하지 않을게요. 필요하시면 다시 말씀해 주세요."

INFO_CHANGE_TOPIC_CHOICE = Choice(
    instructions=(
        "농촌 고령자용 키오스크에서 본인 정보가 바뀌었다는 주민의 말이 어떤 주제에 대한 것인지 하나만 고른다. "
        "주제를 묻는 질문에 대한 짧은 답('소득', '가구요', '집')일 수도 있다."
    ),
    criteria={
        "household": "가구: 함께 사는 가족·가구원 수가 바뀜. 예: 아들이 분가했어, 혼자 살게 됐어, 손주가 들어와 살아, 영감이 돌아가셨어, 가구",
        "income": "소득: 수입·재산·연금 액수가 바뀜. 예: 일을 그만둬서 소득이 줄었어, 수입이 생겼어, 땅을 팔았어, 소득",
        "support": "지원: 받고 있는 복지 지원·수급 자격이 바뀌었거나 새로 받고 싶음. 예: 기초수급이 끊겼어, 지원받던 게 바뀌었어, 지원",
        "housing": "주거: 사는 곳·주소·집 형편이 바뀜. 예: 이사했어, 주소가 바뀌었어, 전세에서 월세로 바꿨어, 집, 주거",
        "farming": "농업: 농사·농지·경작 면적이 바뀜. 예: 농사를 그만뒀어, 밭을 더 빌렸어, 농업인 등록, 농업, 농사",
        "protected": "보호: 장애·돌봄·보호자·건강 상태처럼 보호가 필요한 사정이 바뀜. 예: 장애 등급이 바뀌었어, 돌봐 줄 사람이 없어졌어, 보호",
        "other": "기타: 위 주제에 들지 않는 정보(전화번호 등)이거나 '기타'라고 답함. 예: 전화번호가 바뀌었어, 기타, 그 밖의 것",
        "UNKNOWN": "아직 어떤 주제인지 알 수 없음. 예: 내 정보가 바뀐 것 같아, 내 정보 고쳐줘, 정보 수정할래, 잘 모르겠어, 뭐가 있지?",
        "STOP": "정보 수정 요청을 그만두거나 다른 기능을 원함. 예: 됐어, 그만할래, 안 할래, 장터 보여줘, 품앗이 할래",
    },
)

INFO_CHANGE_CONFIRM_CHOICE = Choice(
    instructions="정보 수정 요청 내용을 한 문장으로 요약해 들려주고 '이 내용이 맞나요?'라고 물은 뒤의 주민 응답을 분류한다.",
    criteria={
        "confirm": "요약이 맞으니 그대로 전해 달라. 예: 맞아, 그래, 응, 네, 그렇게 전해 줘, 맞다",
        "correct": "요약이 틀렸거나 빠진 게 있다며 바로잡을 내용을 함께 말함. 예: 아들이 아니라 딸이야, 소득 말고 주소가 바뀌었어, 하나 더 있는데 이사도 했어",
        "wrong": "요약이 틀렸다고만 하고 무엇이 다른지는 말하지 않음. 예: 아니, 틀렸어, 그게 아니야, 다시 말할래",
        "reject": "정보 수정 요청 자체를 하지 않겠다. 예: 됐어, 안 할래, 그만할게, 전하지 마, 요청 안 해도 돼",
        "hold": "아직 정하지 않았거나 다시 듣고 싶음. 예: 잠깐, 음, 뭐라고?, 다시 말해 줘, 생각 좀 해볼게",
    },
)


class InfoChangeSummary(BaseModel):
    # 요약 가능 / 무엇이 바뀌었는지 알 수 없음 / 요청을 그만두겠다는 말 / 주제를 다시 고르겠다는 말 [AI 수정] 261015
    status: Literal["OK", "UNCLEAR", "STOP", "RETOPIC"]
    # 최종 주제: 처음 고른 주제를 유지하되, 주민이 말을 바꿔 다른 주제가 분명해졌으면 그 주제 [AI 추가] 261015
    topic: Optional[Literal["household", "income", "support", "housing", "farming", "protected", "other"]] = None
    summary_text: str = ""  # 담당자에게 전할 한 문장
    related_program_id: Optional[str] = None  # 이것 때문에 신청하고 싶다고 한 복지 사업 (목록에 있을 때만)

info_change_summary_model = model.with_structured_output(InfoChangeSummary)

INFO_CHANGE_SUMMARY_SYSTEM = """
너는 농촌 고령자용 키오스크에서 주민의 정보 수정 요청을 지자체 담당자에게 전할 한 문장으로 요약하는 에이전트다.
AI 는 정보를 직접 고치지 않는다. 담당자가 읽고 확인할 요청 문장만 만든다.

status:
- OK: 무엇이 어떻게 바뀌었는지(또는 무엇을 고쳐 달라는지) 알 수 있다.
- UNCLEAR: 바뀐 내용을 알 수 없다. 예: 몰라, 그냥 바뀐 것 같아, 음, 뭐더라
- STOP: 요청을 그만두겠다는 말이다. 예: 됐어, 그만할래, 안 할래
- RETOPIC: 바뀐 내용은 말하지 않고 주제만 다시 고르겠다는 말이다. 예: 주제 바꿀래, 주제를 잘못 골랐어, 다른 거 고를래
  (다시 고를 주제나 바뀐 내용을 함께 말했으면 RETOPIC 이 아니라 OK 다. 예: 소득 말고 주거야, 주제가 틀렸어 이사한 거야)
- 판단은 마지막 말을 기준으로 한다.

topic (status 가 OK 일 때):
- 주민이 처음 고른 주제를 그대로 쓴다.
- 주민이 주제를 바꾸겠다고 했거나("소득 말고 주거야"), 고친 말 때문에 바뀐 내용이 다른 주제임이 분명하면 그 주제로 바꾼다.
- household(가구: 가구원 수·함께 사는 가족), income(소득: 수입·재산·연금 액수), support(지원: 복지 지원·수급 자격),
  housing(주거: 이사·주소·집 형편), farming(농업: 농사·농지), protected(보호: 장애·돌봄·보호자), other(기타: 그 밖의 것)
- 여러 주제가 섞였으면 주민이 고른 주제를 유지한다.

summary_text 규칙 (status 가 OK 일 때):
- 주민이 말한 사실만 담은 한 문장. 말하지 않은 내용(금액, 날짜, 사업 이름 등)을 지어내지 않는다.
- 주민에게 그대로 읽어 줄 문장이므로 쉬운 말과 해요체로 쓰고, "~고쳐 주세요." / "~확인해 주세요." 처럼 요청으로 끝낸다.
- 주민 말이 여러 번이면 뒤의 말이 앞의 말을 고친 것이다. 고친 내용을 반영한다.
- 뒤의 말이 "그거 말고", "처음 말한 건 빼고", "전혀 다른 거야"처럼 앞의 말을 버리라는 뜻이면 앞의 내용은 요약에 넣지 않는다.
- 예: "작년에 일을 그만둬 소득이 많이 줄었고 아들이 분가해 가구원이 한 명 줄었으니 정보를 고쳐 주세요."
- 예: "소득이 바뀌어 기초연금 신청 대상이 될 수 있는지 확인하고 정보를 고쳐 주세요."

related_program_id:
- 주민이 이 정보를 고쳐서 신청하고 싶다고 한 복지 사업이 '복지 사업 목록'에 있으면 그 program_id.
- 목록에 없거나 신청하고 싶은 사업을 말하지 않았으면 null. 목록에 없는 ID 를 만들지 않는다.
"""

# 정보 수정 노드 (진입점): 새로 시작하는지, 어느 단계의 답인지 정한다
def info_change_request_node(state: AppState):
    step = INFO_CHANGE_STEPS.get(state.get("action"))
    if step:
        return {"info_change_next": step}

    # 새로 시작: 접수 API 가 회원 전용이라 비회원은 여러 번 묻기 전에 먼저 안내한다
    if not state.get("member_id"):
        return {
            **info_change_end("정보 수정 요청은 본인 확인을 하신 뒤에 할 수 있어요.", "INFO_CHANGE_MEMBER_ONLY"),
            "info_change_next": "end",
        }

    return {
        "info_change_state": {"topic": None, "details": [], "summary_text": "", "related_program_id": None, "confirmed": False},
        "info_change_next": "topic",
    }

def route_info_change(state: AppState):  # (라우팅 함수) topic, detail, confirm, end
    return state.get("info_change_next") or "end"


def topic_selection_node(state: AppState):  # 어떤 주제에 대한 정보를 수정하고 싶은지 선택
    text = state.get("user_message", "").strip()
    request = dict(state.get("info_change_state") or {})
    asked = state.get("action") == "INFO_CHANGE_TOPIC"  # 주제를 물어본 뒤의 답인지 (아니면 첫 발화)

    topic = classify_member_request_choice("topic", INFO_CHANGE_TOPIC_CHOICE, {"user_message": text})

    if topic == "STOP":
        return info_change_end(INFO_CHANGE_STOPPED, "INFO_CHANGE_CANCELLED")

    if topic == "UNKNOWN":
        if not asked:
            return {"response": INFO_CHANGE_TOPIC_QUESTION, "action": "INFO_CHANGE_TOPIC", "info_change_state": request}

        # 물어봤는데도 고르지 못하면 한 번만 더 묻고, 그래도 모르면 기타로 받는다 (담당자가 내용을 보고 분류한다)
        if not request.get("topic_retry"):
            request["topic_retry"] = True
            return {
                "response": "잘 모르시겠으면 '기타'라고 하셔도 돼요. " + INFO_CHANGE_TOPIC_QUESTION,
                "action": "INFO_CHANGE_TOPIC",
                "info_change_state": request,
            }
        topic = "other"

    request["topic"] = topic

    # 첫 발화에 주제가 드러났다면 그 말도 바뀐 내용의 일부다 ("이사했어" -> 요약에 함께 쓴다)
    if not asked:
        request["details"] = [*request.get("details", []), text]

    label = INFO_CHANGE_TOPIC_LABELS[topic]
    question = (
        "무엇이 어떻게 바뀌었는지 말씀해 주세요."
        if topic == "other" else f"{label} 정보에서 무엇이 어떻게 바뀌었는지 말씀해 주세요."
    )
    return {"response": question, "action": "INFO_CHANGE_DETAIL", "info_change_state": request}


def change_detail_node(state: AppState):  # 사용자가 수정 요청 사항을 설명한다.
    text = state.get("user_message", "").strip()
    request = dict(state.get("info_change_state") or {})
    request["details"] = [*request.get("details", []), text]
    return {"info_change_state": request}


def change_summary_node(state: AppState):  # AI가 사용자의 요청 사항을 1문장으로 요약한다.
    request = dict(state.get("info_change_state") or {})
    programs = fetch_welfare_programs()
    program_ids = {p["program_id"] for p in programs}

    program_lines = "\n".join(f"- {p['program_id']}: {p['title']}" for p in programs) or "(없음)"
    detail_lines = "\n".join(f"{i}. {d}" for i, d in enumerate(request.get("details", []), start=1))

    result = info_change_summary_model.invoke([
        SystemMessage(content=INFO_CHANGE_SUMMARY_SYSTEM),
        HumanMessage(content=(
            f"주제: {INFO_CHANGE_TOPIC_LABELS.get(request.get('topic'), '기타')}\n"
            f"주민이 한 말 (순서대로):\n{detail_lines}\n\n"
            f"복지 사업 목록:\n{program_lines}"
        )),
    ])
    summary_text = result.summary_text.strip()
    print("[member_request] info_change summary ->", result)

    if result.status == "STOP":
        return info_change_end(INFO_CHANGE_STOPPED, "INFO_CHANGE_CANCELLED")

    if result.status == "RETOPIC":  # 주제 질문으로 돌아간다 (한 말은 남겨 두고, 새 주제를 고른 뒤 이어서 요약에 쓴다) [AI 추가] 261015
        request["topic"] = None
        request["topic_retry"] = False
        return {
            "response": "네, 주제를 다시 골라 주세요. " + INFO_CHANGE_TOPIC_QUESTION,
            "action": "INFO_CHANGE_TOPIC",
            "info_change_state": request,
        }

    if result.status == "UNCLEAR" or not summary_text:
        return {
            "response": "무엇이 어떻게 바뀌었는지 조금 더 자세히 말씀해 주시겠어요?",
            "action": "INFO_CHANGE_DETAIL",
            "info_change_state": request,
        }

    if result.topic and result.topic != request.get("topic"):  # 주민이 말을 바꿔 주제가 달라졌다 [AI 추가] 261015
        print("[member_request] info_change topic ->", request.get("topic"), "→", result.topic)
        request["topic"] = result.topic
    request["summary_text"] = summary_text
    request["related_program_id"] = result.related_program_id if result.related_program_id in program_ids else None

    return {
        "response": summary_question(request),
        "action": "info_change_confirm",
        "info_change_state": request,
    }


def change_confirm_node(state: AppState):  # 사용자가 AI의 요약본을 듣고 맞는지 아닌지 확인한다.
    text = state.get("user_message", "").strip()
    request = dict(state.get("info_change_state") or {})

    decision = classify_member_request_choice("confirm", INFO_CHANGE_CONFIRM_CHOICE, {"user_message": text})

    if decision == "confirm":  # "맞다"고 했을 때만 confirmed = True
        request["confirmed"] = True
        return {"info_change_state": request, "info_change_next": "submit"}

    if decision == "correct":  # 바로잡은 내용을 더해 다시 요약한다
        request["details"] = [*request.get("details", []), text]
        return {"info_change_state": request, "info_change_next": "summary"}

    if decision == "wrong":
        return {
            "response": "어떤 부분이 다른지 다시 말씀해 주세요.",
            "action": "INFO_CHANGE_DETAIL",
            "info_change_state": request,
            "info_change_next": "wait",
        }

    if decision == "reject":
        return {**info_change_end(INFO_CHANGE_STOPPED, "INFO_CHANGE_CANCELLED"), "info_change_next": "wait"}

    # hold: 요약을 다시 들려준다
    return {
        "response": summary_question(request),
        "action": "info_change_confirm",
        "info_change_next": "wait",
    }

def route_after_change_confirm(state: AppState):  # (라우팅 함수) submit, summary, wait
    return state.get("info_change_next") or "wait"


def connect_backend_info_change_node(state: AppState):  # 확인받은 요청을 백엔드에 전달 (한 번만 호출)
    request = state.get("info_change_state") or {}

    try:
        create_info_change_request({**request, "topic": request.get("topic") or "other"})
    except BackendUserError as e:
        return info_change_end(e.message, "INFO_CHANGE_FAILED")

    return info_change_end(INFO_CHANGE_DONE, "INFO_CHANGE_COMPLETED")


# # 사용자 피드백 # # [AI 수정] 261014
# TODO: 불만·건의 내용 수집 → 요약 확인 → 백엔드 전달 (API-HLP-09 POST /api/member-feedback)
# 사용자 피드백 노드
def member_feedback_node(state: AppState):
    return {
        "action": None,
        "response": "이용 후기·건의 남기기는 아직 준비 중이에요.",
        "active_flow": None,  # 구현 전에는 다음 발화가 이 기능에 붙잡히지 않도록 빠져나온다
    }
