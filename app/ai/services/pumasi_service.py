from datetime import date, datetime, timedelta
import requests

from app.ai.state import AppState

from app.core.config import settings
# [백엔드 수정] 세션 토큰 + 단말 키(X-Kiosk-Key) 헤더, 백엔드 오류 -> 사용자 문장 변환 도구
from app.ai.services.backend_client import auth_headers, check_response, BackendUserError  # [백엔드 수정] BackendUserError 추가
from app.ai.mocks.mock_data import (
    MOCK_PUMASI_HELP_REQUEST_LIST,
    MOCK_PUMASI_HELP_APPLICATION
)
from app.ai.nodes.fast_words import _fast_words, SELECT_COMMON_WORDS  # 품앗이·장터 공통 fast path 도구 [AI 수정] 261016

# # 모집 목록
# 품앗이 모집 목록 조회.
def fetch_pumasi_list() -> list[dict]:
    # 모의 데이터 사용
    if settings.use_mock:
        return [pumasi.copy() for pumasi in MOCK_PUMASI_HELP_REQUEST_LIST]

    # 백엔드 연동
    response = requests.get(
        f"{settings.backend_base_url}/help-requests",
        # [백엔드 수정] 명세 v15 는 기본으로 '지원할 수 있는 모집'만 준다. 모델 화면은 정원 마감 건도 보여주므로 함께 요청
        params={"include_full": "true"},
        headers=auth_headers(),  # [백엔드 수정] 회원이면 등록/지원한 모집의 세부 장소가 함께 온다
        timeout=settings.backend_timeout
    )
    check_response(response)  # [백엔드 수정]
    # [백엔드 수정] 명세 v15 MVP-07 응답은 {personalized, items: [...], next_cursor, is_empty} 모양이라 목록만 꺼낸다
    return response.json()["items"]

# # 지원 내역
# 내 지원 내역 조회 요청 키워드 (이 경우 전체 품앗이 목록 없이 내 지원 내역만 보여준다)
# [백엔드 수정] 260930 — "신청"도 "지원"과 같은 뜻으로 자주 쓰는데(예: "내가 신청한 목록") 이 목록에
# 없어서 전체 품앗이 목록까지 같이 보여주는 문제가 있었음 -> "신청" 계열 표현 추가
MY_APPLICATION_KEYWORDS = [
    "지원 내역", "지원내역", "지원한 내역",
    "내가 지원한", "내 지원",
    "참여 내역", "참여내역",
    "신청 내역", "신청내역", "신청한 내역",
    "내가 신청한", "내 신청", "신청한 목록",
]

# 지원 취소 의사 키워드 ("내가 지원한 거 취소할래" 가 지원 내역 조회로 가지 않도록)
CANCEL_KEYWORDS = ["취소", "안 할래", "안할래", "빠질래"]

def is_my_application_request(text: str) -> bool:
    return any(keyword in text for keyword in MY_APPLICATION_KEYWORDS)

# 목록·지원·취소 요청에 공통으로 붙는, 조건이 아닌 말
PUMASI_FAST_COMMON_WORDS = (
    "품앗이", "일손", "일거리", "할일", "필요한일", "도울일", "도와줄일", "도움", "목록", "리스트", "내역",
    "좀", "거", "것", "꺼", "걸", "그", "요", "지금", "현재", "전체", "전부", "모든", "무슨", "어떤", "뭐", "뭔", "뭐가",
    "있어요", "있어", "있나요", "있나", "있니", "있는지", "있는", "있으면",
    "보여주세요", "보여줘요", "보여줘", "보여줄래", "볼래", "보자", "봐", "알려주세요", "알려줘요", "알려줘", "줘", "주세요",
    "할수있는", "하는", "나도", "저도", "내가", "제가", "내", "제", "하나",
    "다시",  # [AI 추가] 261012 "다시 목록 보여줘" (끝난 일 뒤의 '다시'는 PUMASI_DONE_ACTIONS 에서 먼저 본다)
)
# 목록·내 지원 내역 보기 ("품앗이 뭐 있어?", "내가 지원한 내역 보여줘")
PUMASI_FAST_LIST_RE = _fast_words(
    *PUMASI_FAST_COMMON_WORDS,
    "지원한", "신청한", "참여한", "지원", "신청", "참여", "필요한", "도와줄", "도울",
)
# 일반 지원 의사 ("품앗이 지원하고 싶어", "일손 좀 돕고 싶어", "나도 품앗이 참여할래")
PUMASI_FAST_APPLY_WORDS = (
    "지원하고싶어요", "지원하고싶어", "지원하고싶다", "지원하고싶은데", "지원할래요", "지원할래", "지원할게요", "지원할게",
    "지원해볼래", "지원하려고", "지원하기", "지원",
    "참여하고싶어요", "참여하고싶어", "참여하고싶다", "참여할래요", "참여할래", "참여할게요", "참여할게", "참여",
    "신청하고싶어", "신청할래", "신청할게", "신청",
    "돕고싶어요", "돕고싶어", "돕고싶다", "돕고싶은데", "도와줄래", "도와줄게", "도와주고싶어", "도와드릴게", "돕기",
    "하고싶어요", "하고싶어", "하고싶다", "하고싶은데", "할래요", "할래", "할게요", "할게", "해볼래",
)
PUMASI_FAST_APPLY_RE = _fast_words(*PUMASI_FAST_COMMON_WORDS, *PUMASI_FAST_APPLY_WORDS)
# 일반 지원 취소 의사 ("품앗이 지원한 거 취소할래", "취소할 수 있는 품앗이 지원 있으면 보여줘")
PUMASI_FAST_APPLY_SELECT_RE = _fast_words(
    *SELECT_COMMON_WORDS,
    "할게요", "할게", "할께", "할래요", "할래", "하겠습니다", "하겠어", "할거야", "하자",
    "지원", "지원할게", "지원할래", "지원해줘", "참여", "참여할게", "참여할래", "신청", "신청할게",
    "지원하고싶어요", "지원하고싶어", "참여하고싶어", "신청하고싶어",
)

PUMASI_FAST_CANCEL_WORDS = (
    "지원한", "신청한", "참여한", "지원", "신청", "참여", "하겠다고한", "한다고한",
    "취소하고싶어", "취소할래요", "취소할래", "취소할게요", "취소할게", "취소해줘", "취소해주세요", "취소해", "취소할수있는",
    "취소하려고", "취소", "빼줘", "뺄래", "빠질래", "안할래", "안할게",
)
PUMASI_FAST_CANCEL_RE = _fast_words(*PUMASI_FAST_COMMON_WORDS, *PUMASI_FAST_CANCEL_WORDS)
PUMASI_FAST_CANCEL_SELECT_RE = _fast_words(*SELECT_COMMON_WORDS, *PUMASI_FAST_CANCEL_WORDS)

# 로그인 회원의 품앗이 지원 내역 조회
def fetch_my_pumasi_applications(
    member_id: str, 
    session_token: str | None = None, 
) -> list[dict]:
    # [백엔드 수정] 비회원(member_id 없음)은 지원 내역이 없다. 회원 전용 API 를 호출하지 않는다.
    if not member_id:
        return {
            "success": False,
            "user_sentences": ["본인 확인을 하신 뒤에 볼 수 있어요."],
        }

    # 모의 데이터 사용
    if settings.use_mock:
        return {
            "success": True,
            "data": [
                application.copy()
                for application in MOCK_PUMASI_HELP_APPLICATION
                if application.get("applicant_member_id") == member_id
            ],
        }
    
    # 백엔드 연동
    headers = auth_headers()

    if session_token:
        headers["Authorization"] = f"Bearer {session_token}"
    try:
        response = requests.get(
            f"{settings.backend_base_url}/help-applications",
            # [백엔드 수정] 회원은 세션 토큰으로 정해지므로 member_id 는 보내지 않는다
            headers=auth_headers(),
            timeout=settings.backend_timeout
        )

        # [백엔드 수정] check_response 는 성공이면 응답 객체를(성공 응답은 bool 로 True 라서 오류로 오인됨),
        # 실패면 BackendUserError 를 던진다. 반환값을 오류로 보지 않고 예외로 받아 사용자 문장으로 바꾼다.
        try:
            check_response(response)
        except BackendUserError as e:
            return {"success": False, "user_sentences": [e.message]}

        return {
            "success": True, 
            "data": response.json(), 
        }

    except requests.RequestException:
        return {
            "success": False,
            "user_sentences": [
                "품앗이 지원 내역을 불러오지 못했어요. 잠시 후 다시 시도해 주세요."
            ],
        }

# 모의 데이터용 지원 상태 이름 (백엔드 명세 코드와 같게: 내부 CONFIRMED -> APPLIED)
MOCK_APPLICATION_STATUS_LABELS = {
    "APPLIED": "지원 완료",
    "CANCELLED": "지원 취소",
    "ATTENDED": "참여 완료",
    "NO_SHOW": "불참",
}

# 로그인 회원의 품앗이 지원 내역 보기용 조회 (API MVP-10 /me/help-applications)
# 모집 정보(작업 내용·작업일·장소)와 지원 상태 이름이 함께 와서, 모집이 마감·종료돼도 내역을 보여줄 수 있다.
def fetch_my_pumasi_application_items(member_id: str) -> dict:
    if not member_id:
        return {
            "success": False,
            "user_sentences": ["본인 확인을 하신 뒤에 볼 수 있어요."],
        }

    # 모의 데이터 사용
    if settings.use_mock:
        items = []
        for application in MOCK_PUMASI_HELP_APPLICATION:
            if application.get("applicant_member_id") != member_id:
                continue

            request = next(
                (
                    r for r in MOCK_PUMASI_HELP_REQUEST_LIST
                    if r.get("help_request_id") == application.get("help_request_id")
                ),
                None
            )
            if request is None:
                continue

            code = application.get("application_status")
            code = "APPLIED" if code == "CONFIRMED" else code
            items.append({
                "application_id": application.get("application_id"),
                "help_request_id": request["help_request_id"],
                "task": request["task"],
                "work_date": request["work_date"],
                "time_slot": request["time_slot"],
                "place": request["place"],
                "status": {
                    "code": code,
                    "label": MOCK_APPLICATION_STATUS_LABELS.get(code, code),
                },
            })

        return {"success": True, "data": items}

    # 백엔드 연동
    try:
        response = requests.get(
            f"{settings.backend_base_url}/me/help-applications",
            params={"limit": 100},
            headers=auth_headers(),
            timeout=settings.backend_timeout
        )

        try:
            check_response(response)
        except BackendUserError as e:
            return {"success": False, "user_sentences": [e.message]}

        return {
            "success": True,
            "data": response.json().get("items", []),
        }

    except requests.RequestException:
        return {
            "success": False,
            "user_sentences": [
                "품앗이 지원 내역을 불러오지 못했어요. 잠시 후 다시 시도해 주세요."
            ],
        }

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
            # [AI 수정] 261030 지원 마감은 묻지 않는다. 백엔드와 같은 규칙(작업일 전날 18:00)
            "apply_deadline_at": f"{date.fromisoformat(request['work_date']) - timedelta(days=1)}T18:00:00+09:00"
        }

        MOCK_PUMASI_HELP_REQUEST_LIST.append(new_request)

        return {
            "success": True,
            "request": new_request
        }
    
    # 백엔드 연동
    # [백엔드 수정] 세션 토큰 + 단말 키. 인자로 받은 session_token 이 있으면 그 값을 우선한다.
    headers = auth_headers()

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
        },  # [AI 수정] 261030 apply_deadline_at 보내지 않기로 (백엔드가 작업일 전날 18:00 으로 정한다)
        headers=headers,
        timeout=settings.backend_timeout
    )

    check_response(response)  # [백엔드 수정] 회원 전용/검증 오류는 사용자 문장(BackendUserError)으로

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

        # [백엔드 수정] 반환값이 {success, data} 로 바뀌어서 data 만 꺼낸다
        applications = fetch_my_pumasi_applications(member_id).get("data", [])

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
            "status": "CONFIRMED"  # [백엔드 수정] member_id 는 세션으로 정해지므로 보내지 않음
        },
        headers=auth_headers(),
        timeout=settings.backend_timeout
    )

    check_response(response)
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
    # [백엔드 수정] 세션 토큰 + 단말 키
    headers = auth_headers()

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
    # [백엔드 수정] 401/403(회원 전용, 세션 문제)도 안내 문장이 오므로 같은 방식으로 처리
    if response.status_code in (401, 403, 404, 409):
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
    # [백엔드 수정] 반환값이 {success, data} 로 바뀌어서 data 만 꺼낸다
    applications = fetch_my_pumasi_applications(member_id).get("data", [])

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
        headers=auth_headers(),  # [백엔드 수정] 세션 토큰 + 단말 키 (member_id 는 세션으로 정해짐)
        timeout=settings.backend_timeout
    )

    check_response(response)  # [백엔드 수정]

    return {
        "success": True,
        "application_id": application_id
    }
