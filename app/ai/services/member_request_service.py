import uuid

import requests

from app.core.config import settings
from app.ai.services.backend_client import auth_headers, check_response, BackendUserError
from app.ai.services.pumasi_service import fetch_my_pumasi_application_list  # [AI 수정] 261115
from app.ai.services.market_service import fetch_my_market_requests


INFO_CHANGE_TOPIC_LABELS = {
    "household": "가구", "income": "소득", "support": "지원", "housing": "주거",
    "farming": "농업", "protected": "보호", "other": "기타",
}


# 정보 수정 요청에 붙일 관련 복지 사업 후보 (MVP-17 GET /api/welfare-programs) [AI 추가] 261015
# 관련 사업은 선택 항목이라 목록을 못 불러와도 요청 접수는 계속한다.
def fetch_welfare_programs() -> list[dict]:
    if settings.use_mock:
        return []

    try:
        response = requests.get(
            f"{settings.backend_base_url}/welfare-programs",
            params={"limit": 20},
            headers=auth_headers(),
            timeout=settings.backend_timeout
        )
        check_response(response)
    except (requests.RequestException, BackendUserError):
        return []

    return [
        {"program_id": p["program_id"], "title": p["title"]}
        for p in response.json().get("items", [])
        if p.get("program_id") and p.get("title")
    ]


def info_change_end(response: str, action: str) -> dict:  # 정보 수정 요청을 마치고 기능에서 빠져나온다
    return {
        "response": response,
        "action": action,
        "info_change_state": None,
        "info_change_next": None,
        "active_flow": None,
    }

def summary_question(request: dict) -> str:  # TTS 로 그대로 읽힌다. 주제도 함께 들려줘 주제가 틀렸으면 바로잡게 한다 [AI 수정] 261015
    label = INFO_CHANGE_TOPIC_LABELS.get(request.get("topic"), "기타")
    return f"{label} 정보 수정으로 이렇게 전해 드릴게요. {request.get('summary_text', '')} 이 내용이 맞나요?"



# 정보 수정 요청 접수 (API-MBR-07 POST /api/me/info-change-requests) [AI 추가] 261015
def create_info_change_request(request: dict) -> dict:
    # 모의 데이터 사용
    if settings.use_mock:
        return {
            "success": True,
            "request": {
                "info_change_request_id": str(uuid.uuid4()),
                "status": {"code": "RECEIVED", "label": "접수됨"},
                "sentences": ["담당자가 확인하고 연락드려요."],
            }
        }

    # 백엔드 연동 (회원 전용: 세션 토큰 + 단말 키)
    response = requests.post(
        f"{settings.backend_base_url}/me/info-change-requests",
        json={
            "topic": request["topic"],
            "summary_text": request["summary_text"],
            "related_program_id": request.get("related_program_id"),
            "confirmed": request.get("confirmed", False),
        },
        headers=auth_headers(),
        timeout=settings.backend_timeout
    )

    check_response(response)  # 확인 누락·회원 전용 오류는 사용자 문장(BackendUserError)으로

    return {
        "success": True,
        "request": response.json()
    }


# # 이용 후기·건의 # # [AI 추가] 261015
FEEDBACK_SERVICE_LABELS = {"help": "품앗이", "market": "공동구매"}
FEEDBACK_CATEGORY_LABELS = {"no_show": "안 옴", "late": "늦음", "tool_damage": "도구 파손", "other": "기타"}
FEEDBACK_SENTIMENT_LABELS = {"positive": "좋았음", "negative": "불편함", "neutral": "보통", "mixed": "좋은 점과 불편한 점이 함께 있음"}  # [AI 추가] 261031
FEEDBACK_DONE = "이장님께 전해 드릴게요. 마을에서 함께 살펴볼게요."
FEEDBACK_DONE_POSITIVE = "좋은 말씀 고맙습니다. 이장님께 전해 드릴게요."  # [AI 추가] 261031 살펴볼 문제가 없는 후기용. 저장에 성공했을 때만 쓴다
FEEDBACK_PREVIEW_QUESTION = "이 내용으로 전달할까요?"

def feedback_end(response: str, action: str) -> dict:  # 이용 후기·건의를 마치고 기능에서 빠져나온다
    return {
        "response": response,
        "action": action,
        "feedback_state": None,
        "feedback_next": None,
        "active_flow": None,
    }

def feedback_summary_question(feedback: dict) -> str:  # TTS 로 그대로 읽힌다. 끝 문장은 preview 가 돌려준 확인 문구
    label = FEEDBACK_SERVICE_LABELS.get(feedback.get("service_type"), "")
    question = feedback.get("preview_sentence") or FEEDBACK_PREVIEW_QUESTION
    return f"{label} 이용 후기로 이렇게 전해 드릴게요. {feedback.get('summary_text', '')} {question}"


# 후기에 붙일 관련 품앗이 후보: 내가 지원한 품앗이 (API MVP-10 /me/help-applications)
# 관련 품앗이·방문은 선택 항목이라 못 불러와도 후기 접수는 계속한다.
def fetch_feedback_help_candidates(member_id: str) -> list[dict]:
    result = fetch_my_pumasi_application_list(member_id)
    if not result.get("success"):
        return []

    return [
        {
            "id": item["help_request_id"],
            "text": f"{item.get('work_date', '')} {item.get('place', '')} {item.get('task', '')}".strip(),
        }
        for item in result.get("data", [])
        if item.get("help_request_id")
    ]

# 후기에 붙일 관련 장터 방문 후보: 내가 주문한 방문일 (API-MKT-05 /me/market-requests)
def fetch_feedback_market_candidates() -> list[dict]:
    result = fetch_my_market_requests()
    return [
        {
            "id": visit["visit_id"],
            "text": f"{visit.get('visit_date', '')} {visit.get('mart_name') or ''} 방문".strip(),
        }
        for visit in result.get("visits", [])
        if visit.get("visit_id")
    ]


# 이용 후기·건의 남기기 (API-HLP-09 POST /api/member-feedback)
# 품앗이 지원과 같은 두 번 호출: mode=preview 로 확인 문구를 받고, 주민이 맞다고 하면 mode=submit + confirmed=true
def send_member_feedback(feedback: dict, mode: str) -> dict:
    if settings.use_mock:
        if mode == "preview":
            return {"mode": "preview", "confirm": {"sentences": [FEEDBACK_PREVIEW_QUESTION]}}
        return {
            "feedback_id": str(uuid.uuid4()),
            "status": {"code": "RECEIVED", "label": "접수됨"},
            "sentences": [FEEDBACK_DONE],
        }

    response = requests.post(
        f"{settings.backend_base_url}/member-feedback",
        json={
            "mode": mode,
            "service_type": feedback["service_type"],
            "category": feedback["category"],
            "summary_text": feedback["summary_text"],
            "help_request_id": feedback.get("help_request_id"),
            "market_visit_id": feedback.get("market_visit_id"),
            "confirmed": mode == "submit" and feedback.get("confirmed", False),
        },
        headers=auth_headers(),
        timeout=settings.backend_timeout
    )

    check_response(response)  # 당사자 아님·확인 누락·회원 전용 오류는 사용자 문장(BackendUserError)으로

    return response.json()
