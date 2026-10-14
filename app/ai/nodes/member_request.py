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


# # 사용자 요청 # #
# 사용자 요청 노드
def member_request_node(state: AppState):
    text = state.get("user_message", "").strip()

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
# TODO: 바꿀 내용 수집 → 요약 확인 → 백엔드 전달 (API-MBR-07 POST /api/me/info-change-requests)
# 정보 수정 노드
def info_change_request_node(state: AppState):
    return {
        "action": None,
        "response": "정보 수정 요청은 아직 준비 중이에요.",
        "active_flow": None,  # 구현 전에는 다음 발화가 이 기능에 붙잡히지 않도록 빠져나온다
    }


# # 사용자 피드백 # # [AI 수정] 261014
# TODO: 불만·건의 내용 수집 → 요약 확인 → 백엔드 전달 (API-HLP-09 POST /api/member-feedback)
# 사용자 피드백 노드
def member_feedback_node(state: AppState):
    return {
        "action": None,
        "response": "이용 후기·건의 남기기는 아직 준비 중이에요.",
        "active_flow": None,  # 구현 전에는 다음 발화가 이 기능에 붙잡히지 않도록 빠져나온다
    }
