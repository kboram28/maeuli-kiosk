import json
import re
from typing import Literal, Optional
from pydantic import BaseModel
from datetime import datetime, timedelta
import requests

from langchain_core.messages import SystemMessage, HumanMessage
from langchain_typesafe import Choice, TypeSafeClassifier

from app.ai.state import AppState
from app.core.config import settings
from app.core.time import KST, now_kst
from app.ai.llm import model
from app.ai.services.backend_client import BackendUserError, auth_headers, check_response
from app.ai.services.member_request_service import (  # [AI 추가] 261015
    # 정보 수정 요청
    create_info_change_request, 
    fetch_welfare_programs, 
    info_change_end, summary_question,
    INFO_CHANGE_TOPIC_LABELS,
    # 이용 후기·건의
    FEEDBACK_SERVICE_LABELS, FEEDBACK_CATEGORY_LABELS, FEEDBACK_SENTIMENT_LABELS, FEEDBACK_DONE, FEEDBACK_DONE_POSITIVE,
    feedback_end, feedback_summary_question,
    fetch_feedback_help_candidates, fetch_feedback_market_candidates, send_member_feedback,
)
from app.ai.services.list_filter import (
    compact, describe_date_range, in_date_range, korean_day, normalize_date_range, today_line, valid_day,
)


# 회원 요청 닫힌 선택지 분류 (Jev)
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
        "FEEDBACK": (  # [AI 수정] 261031
            "품앗이나 장터를 이용하고 나서 남기는 칭찬·불만·건의·후기, 또는 무엇을 고칠지 말하지 않고 보고·건의할 게 있다는 말 "
            "(예: 품앗이 신청이 편했어요, 품앗이 온 사람이 일을 대충 했어, 장터 물건이 상했더라, 이런 게 있으면 좋겠어, "
            "보고할 게 있어, 불편한 게 있었어, 건의할 게 있어)."
        ),
    },
)

def classify_member_request_choice(tag: str, choice: Choice, state: dict) -> str:  # [AI 추가] 261015
    decision = member_request_classifier.invoke({"state": state, "questions": {tag: choice}})
    answer = decision.choices[tag]
    print(f"[member_request-jev] {tag} ->", {"choice": answer.choice, "confidence": answer.confidence})
    return answer.choice

def classify_member_request_choices(choices: dict[str, Choice], state: dict) -> dict[str, str]:  # [AI 추가] 261031 같은 말에 대한 여러 질문을 한 번의 호출로 묻는다
    decision = member_request_classifier.invoke({"state": state, "questions": choices})
    answers = {tag: decision.choices[tag] for tag in choices}
    for tag, answer in answers.items():
        print(f"[member_request-jev] {tag} ->", {"choice": answer.choice, "confidence": answer.confidence})
    return {tag: answer.choice for tag, answer in answers.items()}


# 사용자 요청 노드
def member_request_node(state: AppState):
    text = state.get("user_message", "").strip()

    # 정보 수정 요청 진행 중: 다음 발화는 그 질문에 대한 답이므로 다시 분류하지 않는다 [AI 추가] 261015
    if state.get("action") in INFO_CHANGE_STEPS:
        return {
            "member_request_intent": "CHANGE_REQUEST",
            "active_flow": "member_request",
        }
    if state.get("action") in FEEDBACK_STEPS:  # 이용 후기 진행 중 [AI 추가] 261015
        return {
            "member_request_intent": "FEEDBACK",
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


# # 정보 수정 # #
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


# # 사용자 피드백 # #
# 품앗이·공동구매를 이용하고 좋았던 점, 불편했던 점이나 건의를 남기면 이장님께 전달한다 (API-HLP-09 POST /api/member-feedback).
# 품앗이 지원과 같은 두 번 호출: 요약 뒤 mode=preview 로 확인 문구를 받고, 주민이 맞다고 하면 mode=submit + confirmed=true.
# 흐름 (턴마다 START 에서 다시 시작하므로 action 으로 단계를 이어간다) [AI 수정] 261031
# 1턴: "보고할 게 있어" -> member_feedback -> feedback_service_type_check ("품앗이인가요, 공동구매인가요?", action=FEEDBACK_SERVICE)
# 2턴: "품앗이" -> feedback_service_type_check -> (같은 턴) feedback_category ("어떤 점이 좋거나 불편하셨나요?", action=FEEDBACK_CATEGORY)
# 3턴: 답의 평가(sentiment)와 문제 종류(category)를 함께 분류해 갈린다
#       "사람이 안 왔어" -> 문제 신고: "자세히 말씀해 주세요" (action=FEEDBACK_DETAIL) -> 4턴
#       "신청이 불편했어" -> "어떤 점이 불편하셨나요?" (action=FEEDBACK_DETAIL) -> 4턴
#       "신청이 편했어" -> 더 묻지 않고 같은 턴에 feedback_summary (부족하면 요약 노드가 "어떤 점이 좋으셨나요?")
# 4턴: "어제 고추 따기에..." -> feedback_detail -> feedback_summary (요약 + preview 확인 문구, action=feedback_confirm)
# 5턴: "맞아" -> feedback_confirm -> connect_backend_member_feedback (submit) -> "이장님께 전해 드릴게요..."
#       "늦게 온 거야" -> feedback_confirm -> feedback_summary (고친 내용으로 다시 요약 + preview)
# 첫 발화에 서비스·평가가 드러나면("품앗이 온다던 사람이 안 왔어") 그 질문은 건너뛴다.
# 저장 구조는 그대로다: 평가는 feedback_state 에만 두고, 문제 신고가 아니면 category=other 와 summary_text 로 저장한다.
FEEDBACK_STEPS = {  # 답을 기다리는 action -> 다음 턴에 갈 단계
    "FEEDBACK_SERVICE": "service",
    "FEEDBACK_CATEGORY": "category",
    "FEEDBACK_DETAIL": "detail",
    "feedback_confirm": "confirm",
}

FEEDBACK_SERVICE_QUESTION = "품앗이에서 있었던 일인가요, 공동구매에서 있었던 일인가요?"
# [AI 수정] 261031 말하지 않은 문제를 전제하지 않도록 평가에 맞춰 묻는다
FEEDBACK_NEUTRAL_QUESTION = "어떤 점이 좋거나 불편하셨나요?"
FEEDBACK_OPEN_QUESTION = "좋았던 점이나 불편했던 점을 편하게 말씀해 주세요."
FEEDBACK_DETAIL_QUESTION = "어떤 일이 있었는지 자세히 말씀해 주세요. 언제, 어떤 일이었는지 말씀해 주시면 좋아요."
FEEDBACK_SENTIMENT_QUESTIONS = {
    "positive": "어떤 점이 좋으셨나요?",
    "negative": "어떤 점이 불편하셨나요?",
}
FEEDBACK_PROBLEM_CATEGORIES = {"no_show", "late", "tool_damage"}  # 있었던 일을 자세히 들어야 하는 문제 신고: 참여 안함, 지각, 도구 결함 문제
FEEDBACK_STOPPED = "네, 전하지 않을게요. 필요하시면 다시 말씀해 주세요."

FEEDBACK_SERVICE_CHOICE = Choice(
    instructions=(
        "농촌 고령자용 키오스크에서 주민이 남기려는 후기·불편·건의가 품앗이에서 있었던 일인지, 공동구매(이동장터)에서 있었던 일인지 하나만 고른다. "  # [AI 수정] 261031
        "'품앗이인가요, 공동구매인가요?'라는 질문에 대한 짧은 답일 수도 있다."
    ),
    criteria={  # [AI 수정] 261031
        "help": "품앗이(일손 돕기)에서 있었던 일. 예: 품앗이, 품앗이 신청이 편했어요, 품앗이 온 사람이 안 왔어, 밭일 도와준다던 사람이 늦었어, 빌려준 낫이 부러졌어",
        "market": "공동구매·이동장터에서 있었던 일. 예: 공동구매, 장터, 장터 물건이 좋았어요, 장터 차가 안 왔어, 주문한 물건이 상했어, 계란이 깨져서 왔어",
        "UNKNOWN": "어느 쪽인지 아직 알 수 없음. 예: 보고할 게 있어, 불편한 게 있었어, 편했어요, 건의할 게 있어, 할 말이 있어, 잘 모르겠어",
        "STOP": "후기 남기기를 그만두거나 다른 기능을 원함. 예: 됐어, 그만할래, 안 할래, 마을 소식 보여줘",
    },
)

FEEDBACK_CATEGORY_CHOICE = Choice(  # 겪은 문제
    instructions=(  # [AI 수정] 261031
        "농촌 고령자용 키오스크에서 주민이 품앗이·공동구매를 이용하며 겪은 문제가 어떤 종류인지 하나만 고른다. "
        "'어떤 점이 좋거나 불편하셨나요?'라는 질문에 대한 짧은 답일 수도 있다. "
        "주민이 말하지 않은 문제를 짐작하지 않는다. 좋았던 점만 말했으면 UNKNOWN 이다."
    ),
    criteria={
        "no_show": "오기로 한 사람이나 장터가 오지 않음. 예: 안 왔어, 온다던 사람이 안 왔어, 장터 차가 안 왔어, 연락도 없이 안 나타났어",
        "late": "오기는 했지만 늦게 옴. 예: 늦게 왔어, 한 시간이나 늦었어, 장터가 늦게 왔어",
        "tool_damage": "빌려준 도구·장비가 망가지거나 없어짐. 예: 낫이 부러졌어, 경운기가 고장 났어, 빌려준 호미를 안 돌려줬어, 도구가 망가졌어",
        "other": "그 밖의 불편이나 건의. 예: 일을 대충 했어, 물건이 상했어, 이런 게 있으면 좋겠어, 기타, 다른 거야",
        "UNKNOWN": "말한 문제가 없거나 어떤 문제인지 아직 알 수 없음. 예: 품앗이, 공동구매, 신청이 편했어요, 좋았어요, 그냥 그랬어요, 보고할 게 있어, 문제가 있었어, 잘 모르겠어",  # [AI 수정] 261031
        "STOP": "후기 남기기를 그만두거나 다른 기능을 원함. 예: 됐어, 그만할래, 안 할래",
    },
)

FEEDBACK_SENTIMENT_CHOICE = Choice(  # [AI 추가] 261031 긍정/부정적 평가
    instructions=(
        "농촌 고령자용 키오스크에서 주민이 품앗이·공동구매 이용 후기로 한 말이 어떤 평가인지 하나만 고른다. "
        "말하지 않은 문제나 감정을 짐작하지 않는다."
    ),
    criteria={
        "positive": "좋았던 점만 말함. 예: 신청이 편했어요, 도와주신 분이 친절했어요, 물건이 좋았어요",
        "negative": "불편하거나 문제였던 점만 말함. 예: 신청이 불편했어요, 사람이 안 왔어요, 물건이 상했어요",
        "neutral": "좋고 나쁨 없이 그저 그렇다고 평가함. 예: 그냥 그랬어요, 보통이었어요, 나쁘지 않았어요",
        "mixed": "좋은 점과 나쁜 점을 함께 말함. 예: 신청은 편했는데 사람이 늦게 왔어요",
        "UNKNOWN": "아직 평가가 드러나지 않음. 예: 품앗이, 후기 남길래요, 보고할 게 있어, 할 말이 있어",
    },
)

FEEDBACK_CONFIRM_CHOICE = Choice(  # 평가 내용 이대로 전달할지 말지
    instructions="이용 후기·건의를 한 문장으로 요약해 들려주고 '이 내용으로 전달할까요?'라고 물은 뒤의 주민 응답을 분류한다.",
    criteria={
        "confirm": "요약이 맞으니 그대로 전해 달라. 예: 맞아, 그래, 응, 네, 그렇게 전해 줘, 전달해",
        "correct": "요약이 틀렸거나 빠진 게 있다며 바로잡거나 덧붙일 내용을 함께 말함. 맞다는 말 없이 새 내용만 말해도 여기에 든다. 예: 안 온 게 아니라 늦게 온 거야, 품앗이 말고 장터 얘기야, 하나 더 있는데 도구도 망가졌어, 신청이 쉬웠어요, 일정 확인도 편했어요",  # [AI 수정] 261031
        "wrong": "요약이 틀렸다고만 하고 무엇이 다른지는 말하지 않음. 예: 아니, 틀렸어, 그게 아니야, 다시 말할래",
        "reject": "후기를 전하지 않겠다. 예: 됐어, 안 할래, 그만할게, 전하지 마, 그냥 넘어갈래",
        "hold": "아직 정하지 않았거나 다시 듣고 싶음. 예: 잠깐, 음, 뭐라고?, 다시 말해 줘, 생각 좀 해볼게",
    },
)


class FeedbackSummary(BaseModel):
    status: Literal["OK", "UNCLEAR", "STOP"]  # 요약 가능 / 무슨 일인지 알 수 없음 / 그만두겠다는 말
    # 최종 서비스·문제 종류: 고른 값을 유지하되, 주민이 말을 바꿔 다른 값이 분명해졌으면 그 값
    service_type: Optional[Literal["help", "market"]] = None
    category: Optional[Literal["no_show", "late", "tool_damage", "other"]] = None
    sentiment: Optional[Literal["positive", "negative", "neutral", "mixed"]] = None  # [AI 추가] 261031 고친 말까지 반영한 최종 평가
    summary_text: str = ""  # 이장님께 전할 한 문장
    related_id: Optional[str] = None  # 관련 품앗이(help_request_id) 또는 장터 방문(market_visit_id). 후보 목록에 있을 때만

feedback_summary_model = model.with_structured_output(FeedbackSummary)

FEEDBACK_SUMMARY_SYSTEM = """
너는 농촌 고령자용 키오스크에서 주민이 남긴 품앗이·공동구매 이용 후기와 건의를 이장님께 전할 한 문장으로 요약하는 에이전트다.
후기는 칭찬일 수도, 불편이나 건의일 수도 있다. 주민이 말하지 않은 문제를 짐작하지 않는다.

status:
- OK: 무엇이 어땠는지(또는 무슨 일이 있었는지, 무엇을 건의하는지) 알 수 있다. 예: 신청이 편했어요, 사람이 안 왔어요
- UNCLEAR: 무엇에 대한 말인지 알 수 없다. 예: 몰라, 음, 뭐더라, 좋았어요, 그냥 그랬어
- 주민 말이 두 개 이상이고 좋고 나쁨의 평가가 있으면 대상이 없어도 OK 로 요약한다. 같은 질문을 되풀이하지 않기 위해서다.
- STOP: 후기를 그만두겠다는 말이다. 예: 됐어, 그만할래, 안 할래
- 판단은 마지막 말을 기준으로 한다.

service_type / category / sentiment (status 가 OK 일 때):
- 주민이 고른 값을 그대로 쓴다.
- 주민이 바꾸겠다고 했거나("품앗이 말고 장터야", "안 온 게 아니라 늦게 온 거야", "편한 게 아니라 불편했어") 고친 말 때문에 다른 값이 분명하면 그 값으로 바꾼다.
- service_type: help(품앗이), market(공동구매·이동장터)
- category: no_show(안 옴), late(늦음), tool_damage(도구 파손·분실), other(그 밖의 후기·불편·건의)
- sentiment: positive(좋았음), negative(불편함), neutral(보통), mixed(좋은 점과 불편한 점이 함께 있음). 주어진 평가가 없으면 주민 말로 판단하고, 평가가 드러나지 않으면 null.
- 여러 문제가 섞였으면 주민이 고른 값을 유지한다.
- 칭찬이나 보통이라는 평가에는 문제 종류를 붙이지 않는다(category 는 other).

summary_text 규칙 (status 가 OK 일 때):
- 주민이 말한 사실만 담은 한 문장. 말하지 않은 내용(이름, 날짜, 장소, 문제 등)을 지어내지 않는다.
- 주민이 말한 평가를 뒤집거나 과장하지 않고, 말하지 않은 느낌을 덧붙이지 않는다. "사람이 안 왔어요"를 "안 와서 불편했어요"로 쓰지 않는다.
- 좋은 점과 불편한 점을 함께 말했으면 양쪽을 모두 담는다.
- 주민에게 그대로 읽어 줄 문장이므로 쉬운 말과 해요체로 쓴다. 예: "어제 고추 따기 품앗이에 오기로 한 분이 연락 없이 오지 않았어요.", "품앗이 신청이 편했어요."
- 특정 사람을 깎아내리는 표현은 빼고 있었던 일만 담담하게 쓴다.
- 주민 말이 여러 번이면 뒤의 말이 앞의 말을 고친 것이다. 고친 내용을 반영한다.
- 뒤의 말이 "그거 말고", "전혀 다른 거야"처럼 앞의 말을 버리라는 뜻이면 앞의 내용은 요약에 넣지 않는다.

related_id:
- 주민이 말한 일이 '관련 후보 목록'의 품앗이나 장터 방문 중 하나로 분명히 특정되면 그 id.
- 특정되지 않거나 목록이 비었으면 null. 목록에 없는 id 를 만들지 않는다.
"""  # [AI 수정] 261031


def feedback_candidates(state: AppState, service_type: Optional[str]) -> list[dict]:  # 관련 품앗이·방문 후보
    if service_type == "help":
        return fetch_feedback_help_candidates(state.get("member_id"))
    if service_type == "market":
        return fetch_feedback_market_candidates()
    return []


# 사용자 피드백 노드 (진입점): 새로 시작하는지, 어느 단계의 답인지 정한다
def member_feedback_node(state: AppState):
    step = FEEDBACK_STEPS.get(state.get("action"))
    if step:
        return {"feedback_next": step}

    # 새로 시작: 접수 API 가 회원 전용이라 비회원은 여러 번 묻기 전에 먼저 안내한다
    if not state.get("member_id"):
        return {
            **feedback_end("이용 후기는 본인 확인을 하신 뒤에 남길 수 있어요.", "FEEDBACK_MEMBER_ONLY"),
            "feedback_next": "end",
        }

    return {
        "feedback_state": {
            "service_type": None, "category": None, "sentiment": None, "details": [], "pending_messages": [], "summary_text": "",  # [AI 수정] 261031
            "help_request_id": None, "market_visit_id": None, "confirmed": False,
        },
        "feedback_next": "service",  # graph.py 의 route_member_feedback 분기 키, FEEDBACK_STEPS 값과 같아야 한다
    }

def route_member_feedback(state: AppState):  # (라우팅 함수) service, category, detail, confirm, end
    return state.get("feedback_next") or "end"


def feedback_service_type_check_node(state: AppState):  # 공동구매(market)인지 품앗이(help)인지 확인
    text = state.get("user_message", "").strip()
    feedback = dict(state.get("feedback_state") or {})

    service_type = classify_member_request_choice("service_type", FEEDBACK_SERVICE_CHOICE, {"user_message": text})

    if service_type == "STOP":
        return {**feedback_end(FEEDBACK_STOPPED, "FEEDBACK_CANCELLED"), "feedback_next": "wait"}

    if service_type == "UNKNOWN":
        # 서비스를 묻느라 앞말을 잃지 않게 남겨 뒀다가 답과 함께 분류한다 [AI 추가] 261031
        feedback["pending_messages"] = [*feedback.get("pending_messages", []), text]
        return {
            "response": FEEDBACK_SERVICE_QUESTION,
            "action": "FEEDBACK_SERVICE",
            "feedback_state": feedback,
            "feedback_next": "wait",
        }

    # 정해졌으면 같은 턴에 문제 종류로 넘어간다 (첫 발화에 문제까지 드러났으면 그것도 바로 받는다)
    feedback["service_type"] = service_type
    return {"feedback_state": feedback, "feedback_next": "category"}

def route_after_feedback_service(state: AppState):  # (라우팅 함수) category, wait
    return state.get("feedback_next") or "wait"


def wait_for_answer(feedback: dict, question: str, action: str = "FEEDBACK_DETAIL") -> dict:  # [AI 추가] 261031 [백엔드 수정] 261102 — feedback은 호출부(feedback_category_node) 지역변수라 전역에서 못 보여서 NameError 나던 것을 인자로 받게 수정
    return {"response": question, "action": action, "feedback_state": feedback, "feedback_next": "wait"}

def feedback_category_node(state: AppState):  # [AI 수정] 261031 평가(sentiment)와 문제 종류(category)를 함께 분류해 다음 질문을 정한다
    text = state.get("user_message", "").strip()
    feedback = dict(state.get("feedback_state") or {})
    service_type = feedback.get("service_type") or "help"
    asked = state.get("action") == "FEEDBACK_CATEGORY"  # 평가를 물어본 뒤의 답인지
    messages = [*feedback.pop("pending_messages", []), text]  # [AI 추가] 261031 서비스를 묻기 전에 한 말도 함께 본다

    answers = classify_member_request_choices(  # [AI 수정] 261031
        {"sentiment": FEEDBACK_SENTIMENT_CHOICE, "category": FEEDBACK_CATEGORY_CHOICE},
        {"service_type": FEEDBACK_SERVICE_LABELS[service_type], "user_message": " ".join(messages)},
    )
    sentiment, category = answers["sentiment"], answers["category"]  # [AI 추가] 261031

    if category == "STOP":
        return feedback_end(FEEDBACK_STOPPED, "FEEDBACK_CANCELLED")

    # 평가도 문제도 드러나지 않은 말("후기 남길래요")은 후기 내용이 아니므로 저장하지 않고 중립적으로 묻는다
    if sentiment == "UNKNOWN" and category == "UNKNOWN":  # [AI 수정] 261031
        if not asked:
            return wait_for_answer(feedback, FEEDBACK_NEUTRAL_QUESTION, "FEEDBACK_CATEGORY")
        feedback["category"] = "other"  # 물어봤는데도 모르면 기타로 받고 내용을 듣는다 (이장님이 내용을 보고 판단한다)
        return wait_for_answer(feedback, FEEDBACK_OPEN_QUESTION)

    # 평가나 문제가 드러난 말은 그 자체로 내용이므로 요약에 함께 쓴다
    feedback["details"] = [*feedback.get("details", []), *messages]
    feedback["sentiment"] = None if sentiment == "UNKNOWN" else sentiment
    feedback["category"] = category if category in FEEDBACK_PROBLEM_CATEGORIES else "other"

    if category in FEEDBACK_PROBLEM_CATEGORIES:
        return wait_for_answer(feedback, FEEDBACK_DETAIL_QUESTION)
    if sentiment in ("positive", "neutral"):  # 문제 정보를 요구하지 않는다. 내용이 부족하면 요약 노드가 평가에 맞춰 묻는다
        return {"feedback_state": feedback, "feedback_next": "summary"}
    if sentiment == "negative":
        return wait_for_answer(feedback, FEEDBACK_SENTIMENT_QUESTIONS["negative"])
    return wait_for_answer(feedback, FEEDBACK_DETAIL_QUESTION)  # 혼합, 평가 없는 건의

def route_after_feedback_category(state: AppState):  # (라우팅 함수) summary, wait [AI 추가] 261031
    return state.get("feedback_next") or "wait"


def feedback_more_question(feedback: dict) -> str:  # 요약할 내용이 부족할 때 평가에 맞춰 다시 묻는다 [AI 추가] 261031
    if feedback.get("category") in FEEDBACK_PROBLEM_CATEGORIES:
        return "어떤 일이 있었는지 조금 더 자세히 말씀해 주시겠어요?"
    return FEEDBACK_SENTIMENT_QUESTIONS.get(feedback.get("sentiment"), FEEDBACK_NEUTRAL_QUESTION)


def feedback_detail_node(state: AppState):  # 사용자가 있었던 일을 자세히 설명한다.
    text = state.get("user_message", "").strip()
    feedback = dict(state.get("feedback_state") or {})
    feedback["details"] = [*feedback.get("details", []), text]
    return {"feedback_state": feedback}

def feedback_summary_node(state: AppState):  # AI 가 한 문장으로 요약하고, preview(1번째 호출)로 확인 문구를 받아 함께 읽어 준다
    feedback = dict(state.get("feedback_state") or {})
    candidates = feedback_candidates(state, feedback.get("service_type"))

    candidate_lines = "\n".join(f"- {c['id']}: {c['text']}" for c in candidates) or "(없음)"
    detail_lines = "\n".join(f"{i}. {d}" for i, d in enumerate(feedback.get("details", []), start=1))

    result = feedback_summary_model.invoke([
        SystemMessage(content=FEEDBACK_SUMMARY_SYSTEM),
        HumanMessage(content=(
            f"서비스: {FEEDBACK_SERVICE_LABELS.get(feedback.get('service_type'), '모름')}\n"
            f"평가: {FEEDBACK_SENTIMENT_LABELS.get(feedback.get('sentiment'), '모름')}\n"  # [AI 추가] 261031
            f"문제 종류: {FEEDBACK_CATEGORY_LABELS.get(feedback.get('category'), '기타')}\n"
            f"주민이 한 말 (순서대로):\n{detail_lines}\n\n"
            f"관련 후보 목록:\n{candidate_lines}"
        )),
    ])
    summary_text = result.summary_text.strip()
    print("[member_request] feedback summary ->", result)

    if result.status == "STOP":
        return feedback_end(FEEDBACK_STOPPED, "FEEDBACK_CANCELLED")

    if result.status == "UNCLEAR" or not summary_text:
        return {
            "response": feedback_more_question(feedback),  # [AI 수정] 261031
            "action": "FEEDBACK_DETAIL",
            "feedback_state": feedback,
        }

    # 주민이 말을 바꿔 서비스가 달라졌으면 후보 목록도 달라지므로 관련 id 는 새 서비스의 후보에서만 받는다
    if result.service_type and result.service_type != feedback.get("service_type"):
        print("[member_request] feedback service_type ->", feedback.get("service_type"), "→", result.service_type)
        feedback["service_type"] = result.service_type
        candidates = []
    if result.category and result.category != feedback.get("category"):
        print("[member_request] feedback category ->", feedback.get("category"), "→", result.category)
        feedback["category"] = result.category
    if result.sentiment:  # [AI 추가] 261031
        feedback["sentiment"] = result.sentiment
    # 칭찬이나 보통이라는 평가에 문제 종류가 붙어 저장되지 않게 막는다 [AI 추가] 261031
    if feedback.get("sentiment") in ("positive", "neutral"):
        feedback["category"] = "other"

    related_id = result.related_id if result.related_id in {c["id"] for c in candidates} else None
    feedback["summary_text"] = summary_text
    feedback["help_request_id"] = related_id if feedback["service_type"] == "help" else None
    feedback["market_visit_id"] = related_id if feedback["service_type"] == "market" else None

    # 1번째 호출 (mode=preview): 저장하지 않고 확인 문구만 받는다. 관련 품앗이의 당사자인지도 여기서 걸러진다.
    try:
        preview = send_member_feedback(feedback, "preview")
    except BackendUserError as e:
        if not (feedback.get("help_request_id") or feedback.get("market_visit_id")):
            return feedback_end(e.message, "FEEDBACK_FAILED")
        # 관련 품앗이를 잘못 짚었다(당사자 아님 등): 관련 id 없이 다시 확인한다 (선택 항목이므로 후기는 계속 받는다)
        feedback["help_request_id"] = feedback["market_visit_id"] = None
        try:
            preview = send_member_feedback(feedback, "preview")
        except BackendUserError as e:
            return feedback_end(e.message, "FEEDBACK_FAILED")

    sentences = (preview.get("confirm") or {}).get("sentences") or []
    feedback["preview_sentence"] = " ".join(sentences)

    return {
        "response": feedback_summary_question(feedback),
        "action": "feedback_confirm",
        "feedback_state": feedback,
    }

def feedback_confirm_node(state: AppState):  # 사용자가 AI 의 요약본을 듣고 맞는지 아닌지 확인한다.
    text = state.get("user_message", "").strip()
    feedback = dict(state.get("feedback_state") or {})

    decision = classify_member_request_choice("feedback_confirm", FEEDBACK_CONFIRM_CHOICE, {"user_message": text})

    if decision == "confirm":  # "맞다"고 했을 때만 confirmed = True
        feedback["confirmed"] = True
        return {"feedback_state": feedback, "feedback_next": "submit"}

    if decision == "correct":  # 바로잡은 내용을 더해 다시 요약한다 (preview 도 다시 부른다)
        feedback["details"] = [*feedback.get("details", []), text]
        return {"feedback_state": feedback, "feedback_next": "summary"}

    if decision == "wrong":
        return {
            "response": "어떤 부분이 다른지 다시 말씀해 주세요.",
            "action": "FEEDBACK_DETAIL",
            "feedback_state": feedback,
            "feedback_next": "wait",
        }

    if decision == "reject":
        return {**feedback_end(FEEDBACK_STOPPED, "FEEDBACK_CANCELLED"), "feedback_next": "wait"}

    # hold: 요약을 다시 들려준다
    return {
        "response": feedback_summary_question(feedback),
        "action": "feedback_confirm",
        "feedback_next": "wait",
    }

def route_after_feedback_confirm(state: AppState):  # (라우팅 함수) submit, summary, wait
    return state.get("feedback_next") or "wait"

def connect_backend_member_feedback_node(state: AppState):  # 2번째 호출 (mode=submit + confirmed=true): 확인받은 후기를 저장
    feedback = state.get("feedback_state") or {}

    try:
        result = send_member_feedback(feedback, "submit")
    except BackendUserError as e:
        return feedback_end(e.message, "FEEDBACK_FAILED")

    if feedback.get("sentiment") == "positive":  # [AI 추가] 261031 살펴볼 문제가 없는 후기에 "살펴볼게요"라고 하지 않는다
        return feedback_end(FEEDBACK_DONE_POSITIVE, "FEEDBACK_COMPLETED")

    return feedback_end(" ".join(result.get("sentences") or []) or FEEDBACK_DONE, "FEEDBACK_COMPLETED")
