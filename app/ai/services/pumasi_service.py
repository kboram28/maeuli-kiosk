from datetime import datetime

# [백엔드 연동 추가]
# FastAPI 백엔드 API 호출
import requests

from app.ai.state import AppState

from app.core.config import settings
from app.ai.mocks.mock_data import (
    MOCK_PUMASI_HELP_REQUEST_LIST,
    MOCK_PUMASI_HELP_APPLICATION
)

# 품앗이 모집 목록 조회.
def fetch_pumasi_list() -> list[dict]:
    # 모의 데이터 사용
    if settings.use_mock:
        return [pumasi.copy() for pumasi in MOCK_PUMASI_HELP_REQUEST_LIST]


    # ============================================================
    # [백엔드 연동 추가]
    # Mock을 사용하지 않는 경우 실제 백엔드 API에서
    # 품앗이 모집 목록을 조회
    # GET /api/help-requests
    # ============================================================
    response = requests.get(
        f"{settings.backend_base_url}/help-requests",
        timeout=settings.backend_timeout
    )

    # [백엔드 연동 추가]
    # HTTP 오류 발생 시 예외 처리    
    response.raise_for_status()

    # [백엔드 연동 추가]
    # 백엔드 API 응답을 모델에서 사용할 수 있도록 반환    
    return response.json()

# 로그인 회원의 품앗이 지원 내역 조회
def fetch_my_pumasi_applications(member_id: str) -> list[dict]:
    # 모의 데이터 사용
    if settings.use_mock:
        return [
            application.copy()
            for application in MOCK_PUMASI_HELP_APPLICATION
            if application.get("applicant_member_id") == member_id
        ]
    
    # ============================================================
    # [백엔드 연동 추가]
    # 실제 백엔드에서 회원의 품앗이 신청 내역 조회
    # GET /api/help-applications
    # ============================================================
    response = requests.get(
        f"{settings.backend_base_url}/help-applications",
        params={
            "member_id": member_id
        },
        timeout=settings.backend_timeout
    )

    # [백엔드 연동 추가]
    response.raise_for_status()

    # [백엔드 연동 추가]    
    return response.json()

# 품앗이 인원 모집하기
def create_pumasi_request(
    request: dict,
    session_token: str | None = None
) -> dict:
    # 모의 데이터 사용
    if settings.use_mock:
        max_id = 0

        for item in MOCK_PUMASI_HELP_REQUEST_LIST:
            request_id = item.get("help_request_id", "")

            if request_id.startswith("HR"):
                try:
                    number = int(request_id[2:])
                    max_id = max(max_id, number)
                except ValueError:
                    pass

        new_request_id = f"HR{max_id + 1:03d}"

        new_request = {
            "help_request_id": new_request_id,
            "request_version": 1,
            "work_date": request["work_date"],
            "time_slot": request["time_slot"],
            "place": request["place"],
            "task": request["task"],
            "equipment": request["equipment"],
            "headcount": request["headcount"],
            "applied_count": 0,
            "request_status": {
                "code": "RECRUITING",
                "label": "모집 중"
            },
            "apply_deadline_at": request["apply_deadline_at"]
        }

        MOCK_PUMASI_HELP_REQUEST_LIST.append(new_request)

        return {
            "success": True,
            "request": new_request
        }
    
    # ============================================================
    # [백엔드 연동 추가]
    # 실제 백엔드에 품앗이 모집 생성 요청
    # POST /api/help-requests
    # ============================================================

    # [백엔드 연동 추가]
    # 세션 토큰이 있는 경우 인증 정보 전달
    headers = {}

    if session_token:
        headers["Authorization"] = f"Bearer {session_token}"

    response = requests.post(
        f"{settings.backend_base_url}/help-requests",
        json={
            "work_date": request["work_date"],
            "time_slot": request["time_slot"],
            "place": request["place"],
            "task": request["task"],
            "equipment": request["equipment"],
            "headcount": request["headcount"],
            "apply_deadline_at": request["apply_deadline_at"],
        },
        headers=headers,
        timeout=settings.backend_timeout
    )

    response.raise_for_status()

    return {
        "success": True,
        "request": response.json()
    }


# ============================================================
# [백엔드 연동 추가]
# 실제 백엔드에서 CONFIRMED 상태의
# 품앗이 일정을 조회
# GET /api/help-applications/my
# ============================================================
# 사용자가 품앗이 지원할 때 기존에 지원했던 품앗이와 시간대가 겹치는지 확인
def fetch_my_confirmed_pumasi_schedule(member_id: str) -> list[dict]:
    # 모의 데이터 사용
    if settings.use_mock:
        all_pumasi = fetch_pumasi_list()
        
        # ============================================================
        # [백엔드 연동 추가]
        # 백엔드에서 현재 회원의 품앗이 신청 내역 조회
        # ============================================================
        applications = fetch_my_pumasi_applications(member_id)

        result = []

        for application in applications:
            if application.get("application_status") != "CONFIRMED":
                continue

            request = next(
                (
                    item
                    for item in all_pumasi
                    if item["help_request_id"]
                    == application["help_request_id"]
                ),
                None
            )

            if request:
                result.append(request)

        return result
    
    # 백엔드 연동
    response = requests.get(
        f"{settings.backend_base_url}/help-applications/my",
        params={
            "member_id": member_id,
            "status": "CONFIRMED"
        },
        timeout=settings.backend_timeout
    )

    response.raise_for_status()
    return response.json()

# 품앗이 지원 충돌 시 기존에 있던 지원 내역 제거할 경우
def cancel_existing_pumasi_application(state: AppState, help_request_id: str):
    member_id = state.get("member_id")

    # 모의 데이터 사용
    if settings.use_mock:
        cancelled = False

        for application in MOCK_PUMASI_HELP_APPLICATION:
            if (
                application["applicant_member_id"] == member_id
                and application["help_request_id"] == help_request_id
                and application["application_status"] == "CONFIRMED"
            ):
                application["application_status"] = "CANCELLED"
                cancelled = True
                break

        if not cancelled:
            return {
                "success": False
            }

        # 기존 모집 건 applied_count 감소
        for request in MOCK_PUMASI_HELP_REQUEST_LIST:
            if request["help_request_id"] == help_request_id:
                request["applied_count"] = max(
                    0,
                    request["applied_count"] - 1
                )
                request["request_version"] += 1
                break

        return {
            "success": True
        }

    # 백엔드 연동
    # 현재 CONFIRMED 지원 내역 조회
    applications = fetch_my_pumasi_applications(member_id)

    target_application = next(
        (
            application
            for application in applications
            if application["help_request_id"] == help_request_id
            and application["application_status"] == "CONFIRMED"
        ),
        None
    )

    if target_application is None:
        return {
            "success": False,
            "message": "취소할 기존 품앗이 지원 내역을 찾지 못했습니다."
        }

    application_id = target_application["application_id"]

    # 실제 endpoint는 백엔드 API 명세 확정 후 변경
    response = requests.patch(
        f"{settings.backend_base_url}/help-applications/{application_id}/cancel",
        json={
            "member_id": member_id
        },
        timeout=settings.backend_timeout
    )

    response.raise_for_status()

    return {
        "success": True,
        "application_id": application_id
    }
