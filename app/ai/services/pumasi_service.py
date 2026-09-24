from datetime import datetime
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

    # 백엔드 연동
    response = requests.get(
        f"{settings.backend_base_url}/help-requests",
        timeout=settings.backend_timeout
    )
    response.raise_for_status()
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
    
    # 백엔드 연동
    response = requests.get(
        f"{settings.backend_base_url}/help-applications",
        params={
            "member_id": member_id
        },
        timeout=settings.backend_timeout
    )

    response.raise_for_status()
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

# 사용자가 품앗이 지원할 때 기존에 지원했던 품앗이와 시간대가 겹치는지 확인
def fetch_my_confirmed_pumasi_schedule(member_id: str) -> list[dict]:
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
                result.append({  # 260924 수정
                    **request,
                    "application_id": application["application_id"]
                })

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

def change_pumasi_application(
    member_id: str,
    ### 백엔드 확인 필요 ###
    old_application_id: str,  # 기존 지원 내역
    new_help_request_id: str,  # 새로 지원할 내역
    request_version: int,  # 지원서 버전
    ### 백엔드 확인 필요 ###
    session_token: str | None = None
) -> dict:  # 260924 추가 : 품앗이 지원 사항 교체 목적
    # 모의 데이터 사용
    if settings.use_mock:

        # 기존 CONFIRMED 지원 찾기
        old_application = next(
            (
                application
                for application in MOCK_PUMASI_HELP_APPLICATION
                if application["application_id"] == old_application_id
                and application["applicant_member_id"] == member_id
                and application["application_status"] == "CONFIRMED"
            ),
            None
        )

        if old_application is None:
            return {
                "success": False,
                "message": "기존 품앗이 지원을 찾을 수 없습니다."
            }

        # 새로 지원할 모집 건 찾기
        new_request = next(
            (
                request
                for request in MOCK_PUMASI_HELP_REQUEST_LIST
                if request["help_request_id"] == new_help_request_id
            ),
            None
        )

        if new_request is None:
            return {
                "success": False,
                "message": "새 품앗이 모집을 찾을 수 없습니다."
            }

        # 변경 전에 먼저 검증
        if (
            new_request["request_status"]["code"] != "RECRUITING"
            or new_request["applied_count"] >= new_request["headcount"]
        ):
            return {
                "success": False,
                "message": "새 품앗이에 현재 지원할 수 없습니다."
            }

        old_request = next(
            (
                request
                for request in MOCK_PUMASI_HELP_REQUEST_LIST
                if request["help_request_id"]
                == old_application["help_request_id"]
            ),
            None
        )

        if old_request is None:
            return {
                "success": False,
                "message": "기존 품앗이 모집 정보를 찾을 수 없습니다."
            }

        # 여기까지 모두 검증한 후 변경
        now = datetime.now().astimezone().isoformat()

        old_application["application_status"] = "CANCELLED"
        old_application["cancelled_at"] = now
        old_application["updated_at"] = now

        old_request["applied_count"] = max(0, old_request["applied_count"] - 1)
        old_request["request_version"] += 1

        # 정원이 다시 비면 모집 중으로 변경  260924 추가
        if old_request["applied_count"] < old_request["headcount"]:
            old_request["request_status"] = {
                "code": "RECRUITING",
                "label": "모집 중"
            }

        new_application = {
            "application_id": (
                f"HA{len(MOCK_PUMASI_HELP_APPLICATION) + 1:03d}"
            ),
            "help_request_id": new_help_request_id,
            "applicant_member_id": member_id,
            "applied_request_version": new_request["request_version"],
            "application_status": "CONFIRMED",
            "note": None,

            # 어떤 지원을 교체한 것인지 기록
            "replaced_application_id": old_application_id,

            "cancelled_at": None,
            "applied_at": now,
            "updated_at": now,
        }

        MOCK_PUMASI_HELP_APPLICATION.append(new_application)

        new_request["applied_count"] += 1
        new_request["request_version"] += 1

        if new_request["applied_count"] >= new_request["headcount"]:
            new_request["request_status"] = {
                "code": "FULL",
                "label": "모집 완료"
            }

        return {
            "success": True,
            "application": new_application
        }

    # 백엔드
    headers = {}

    if session_token:
        headers["Authorization"] = f"Bearer {session_token}"

    response = requests.post(
        f"{settings.backend_base_url}/help-applications/change",
        json={
            "member_id": member_id,
            "old_application_id": old_application_id,
            "new_help_request_id": new_help_request_id,
            "request_version": request_version
        },
        headers=headers,
        timeout=settings.backend_timeout
    )

    # 404 / 409는 마감, 기한 경과, 중복 지원, 버전 불일치 등 사용자에게 안내할 수 있는 업무 오류 (260924 추가)
    if response.status_code in (404, 409):
        error_data = response.json()

        return {
            "success": False,
            "error_code": error_data.get("error_code"),
            "user_sentences": error_data.get("user_sentences") or [],
            "message": error_data.get("message")
        }

    # 그 외 HTTP 오류
    response.raise_for_status()

    return {
        "success": True,
        "application": response.json()
    }

# 의도 변경 (260924) : 단순 품앗이 취소 기능 (지원 교체에서는 사용하지 않기로)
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
    response = requests.post(  # 260924 수정
        f"{settings.backend_base_url}/help-applications/{application_id}/cancellations",  # 260924 수정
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
