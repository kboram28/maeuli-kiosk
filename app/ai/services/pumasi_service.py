from datetime import datetime
import requests

from app.ai.state import AppState

from app.core.config import settings
# [백엔드 수정] 세션 토큰 헤더 / 백엔드 오류 -> 사용자 문장 변환 공통 도구
from app.ai.services.backend_client import auth_headers, check_response
from app.ai.mocks.mock_data import (
    MOCK_PUMASI_HELP_REQUEST_LIST,
    MOCK_PUMASI_HELP_APPLICATION
)

# 품앗이 모집 목록 조회.
def fetch_pumasi_list() -> list[dict]:
    # 모의 데이터 사용
    if settings.use_mock:
        return [pumasi.copy() for pumasi in MOCK_PUMASI_HELP_REQUEST_LIST]

    # 백엔드 연동
    response = requests.get(
        f"{settings.backend_base_url}/help-requests",
        headers=auth_headers(),
        timeout=settings.backend_timeout
    )
    check_response(response)  # [백엔드 수정]
    return response.json()

# 로그인 회원의 품앗이 지원 내역 조회
def fetch_my_pumasi_applications(member_id: str) -> list[dict]:
    # [백엔드 수정] 비회원(member_id 없음)은 지원 내역이 없다. 회원 전용 API 를 호출하지 않는다.
    if not member_id:
        return []

    # 모의 데이터 사용
    if settings.use_mock:
        return [
            application.copy()
            for application in MOCK_PUMASI_HELP_APPLICATION
            if application.get("applicant_member_id") == member_id
        ]
    
    # 백엔드 연동
    response = requests.get(
        f"{settings.backend_base_url}/help-applications",
        # [백엔드 수정] 회원은 세션 토큰으로 정해지므로 member_id 는 보내지 않는다
        headers=auth_headers(),
        timeout=settings.backend_timeout
    )

    check_response(response)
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
    
    # 백엔드 연동
    # [백엔드 수정] 세션 토큰은 /ai/chat 이 설정한 현재 대화의 토큰을 사용 (session_token 인자는 하위 호환용)
    headers = auth_headers()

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

    check_response(response)

    return {
        "success": True,
        "request": response.json()
    }

# 사용자가 품앗이 지원할 때 기존에 지원했던 품앗이와 시간대가 겹치는지 확인
def fetch_my_confirmed_pumasi_schedule(member_id: str) -> list[dict]:
    # [백엔드 수정] 비회원은 확정된 일정이 없다
    if not member_id:
        return []

    # 모의 데이터 사용
    if settings.use_mock:
        all_pumasi = fetch_pumasi_list()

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
            "status": "CONFIRMED"
        },
        headers=auth_headers(),  # [백엔드 수정] 회원은 세션 토큰으로 정해짐
        timeout=settings.backend_timeout
    )

    check_response(response)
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

    response = requests.patch(
        f"{settings.backend_base_url}/help-applications/{application_id}/cancel",
        headers=auth_headers(),  # [백엔드 수정]
        timeout=settings.backend_timeout
    )

    check_response(response)

    return {
        "success": True,
        "application_id": application_id
    }


# ============================================================
# [백엔드 수정] 품앗이 지원 / 지원 변경을 실제 백엔드에 저장 (USE_MOCK=false 일 때 사용)
# 예전에는 nodes/pumasi.py 에 주석으로만 있었고, 실제로는 Mock 데이터에만 저장되고 있었음.
# 실패하면 BackendUserError 를 던지고, 메시지는 사용자에게 그대로 보여줄 문장이다.
# ============================================================
def apply_pumasi_via_backend(selected: dict) -> dict:
    """POST /help-requests/{id}/applications — 회원 세션 필요."""
    response = requests.post(
        f"{settings.backend_base_url}/help-requests/"
        f"{selected['help_request_id']}/applications",
        json={
            "mode": "submit",
            "request_version": selected["request_version"],
            "confirmed": True,
            "replace_application_id": None,
            "note": None,
        },
        headers=auth_headers(),
        timeout=settings.backend_timeout,
    )
    check_response(response)
    return response.json()


def change_pumasi_via_backend(old_help_request_id: str, selected: dict) -> dict:
    """POST /help-applications/change — 기존 지원 취소와 새 지원을 한 번에 처리 (중간 실패 시 원상 유지)."""
    response = requests.post(
        f"{settings.backend_base_url}/help-applications/change",
        json={
            "old_help_request_id": old_help_request_id,
            "new_help_request_id": selected["help_request_id"],
            "request_version": selected["request_version"],
        },
        headers=auth_headers(),
        timeout=settings.backend_timeout,
    )
    check_response(response)
    return response.json()
