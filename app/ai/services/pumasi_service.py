from datetime import datetime
from app.ai.state import AppState

from app.ai.mocks.mock_data import (
    MOCK_PUMASI_HELP_REQUEST_LIST, 
    MOCK_PUMASI_HELP_APPLICATION
)

def fetch_pumasi_list() -> list[dict]:  # 모의 데이터 이용
    """
    품앗이 모집 목록 조회.
    """
    return [pumasi.copy() for pumasi in MOCK_PUMASI_HELP_REQUEST_LIST]
# def fetch_pumasi_list():  # 백엔드 API 이용
#     response = requests.get(
#         f"{BACKEND_BASE_URL}/help-requests",
#         timeout=5
#     )
#     response.raise_for_status()
#     return response.json()

def fetch_my_pumasi_applications(member_id: str) -> list[dict]:  # 모의 데이터 이용
    """
    로그인 회원의 품앗이 지원 내역 조회.
    """
    return [
        application.copy()
        for application in MOCK_PUMASI_HELP_APPLICATION
        if application.get("applicant_member_id") == member_id
    ]
# def fetch_my_pumasi_applications(member_id: str) -> list[dict]:  # 백엔드 API 이용
#     response = requests.get(
#         f"{BACKEND_BASE_URL}/help-applications",
#         params={
#             "member_id": member_id
#         },
#         timeout=5
#     )
#
#     response.raise_for_status()
#     return response.json()

def create_pumasi_request(request: dict) -> dict:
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
# def create_pumasi_request(
#     request: dict,
#     session_token: str | None = None
# ) -> dict:
#     headers = {}
#
#     if session_token:
#         headers["Authorization"] = f"Bearer {session_token}"
#
#     response = requests.post(
#         f"{BACKEND_BASE_URL}/help-requests",
#         json={
#             "work_date": request["work_date"],
#             "time_slot": request["time_slot"],
#             "place": request["place"],
#             "task": request["task"],
#             "equipment": request["equipment"],
#             "headcount": request["headcount"],
#             "apply_deadline_at": request["apply_deadline_at"],
#         },
#         headers=headers,
#         timeout=5
#     )
#
#     response.raise_for_status()
#
#     return {
#         "success": True,
#         "request": response.json()
#     }

def fetch_my_confirmed_pumasi_schedule(member_id: str) -> list[dict]:  # 모의 데이터 이용
    """
    현재 사용자가 CONFIRMED 상태로 지원한 품앗이와
    해당 모집 건의 날짜/시간대 정보를 조회한다.
    """
    all_pumasi = fetch_pumasi_list()

    # Mock 버전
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
# def fetch_my_confirmed_pumasi_schedule(member_id: str) -> list[dict]:  # 백엔드 API 이용
#     """
#     Backend API를 통해 사용자의 확정 품앗이 일정을 조회.
#     실제 endpoint는 API 명세 확정 후 변경.
#     """
#
#     response = requests.get(
#         f"{BACKEND_BASE_URL}/help-applications/my",
#         params={
#             "member_id": member_id,
#             "status": "CONFIRMED"
#         },
#         timeout=5
#     )
#
#     response.raise_for_status()
#     return response.json()


def cancel_existing_pumasi_application(state: AppState, help_request_id: str):  # 품앗이 지원 충돌 시 기존에 있던 지원 내역 제거할 경우 (모의 데이터 이용)
    member_id = state.get("member_id")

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
# def cancel_existing_pumasi_application(state: AppState, help_request_id: str):  # 품앗이 지원 충돌 시 기존에 있던 지원 내역 제거할 경우 (백엔드 연동)
#     member_id = state.get("member_id")
#
#     # 현재 CONFIRMED 지원 내역 조회
#     applications = fetch_my_pumasi_applications(member_id)
#
#     target_application = next(
#         (
#             application
#             for application in applications
#             if application["help_request_id"] == help_request_id
#             and application["application_status"] == "CONFIRMED"
#         ),
#         None
#     )
#
#     if target_application is None:
#         return {
#             "success": False,
#             "message": "취소할 기존 품앗이 지원 내역을 찾지 못했습니다."
#         }
#
#     application_id = target_application["application_id"]
#
#     # 실제 endpoint는 백엔드 API 명세 확정 후 변경
#     response = requests.patch(
#         f"{BACKEND_BASE_URL}/help-applications/{application_id}/cancel",
#         json={
#             "member_id": member_id
#         },
#         timeout=5
#     )
#
#     response.raise_for_status()
#
#     return {
#         "success": True,
#         "application_id": application_id
#     }
