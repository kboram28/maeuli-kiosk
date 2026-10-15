import uuid

import requests

from app.core.config import settings
from app.ai.services.backend_client import auth_headers, check_response, BackendUserError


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
