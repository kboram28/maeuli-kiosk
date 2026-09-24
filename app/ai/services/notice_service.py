import requests

from app.core.config import settings
from app.ai.services.backend_client import (
    auth_headers,  # [백엔드 수정]
    check_response,  # [AI 추가] 260925 
)
from app.ai.mocks.mock_data import (
    MOCK_NOTICE_LIST,
    MOCK_NOTICE_VERSIONS,
)

# 공지 불러오기
def get_mock_notices():  # 모의 데이터 용
    result = []

    for notice in MOCK_NOTICE_LIST:
        if notice["publish_status"] != "PUBLISHED":
            continue

        version = MOCK_NOTICE_VERSIONS.get(notice["notice_id"])

        if not version:
            continue

        result.append({
            "noticeId": notice["notice_id"],
            "versionNo": notice["published_version_no"],
            "category": notice["category"],
            "title": version["title"],
            "summary": version["easy_description"],
            "providerOrg": notice["provider_org"],
            "publishStart": notice["publish_start"],
            "publishEnd": notice["publish_end"],
            "asOf": version["as_of"],
        })

    return result

# ============================================================
# [백엔드 수정] 실제 백엔드 공지 API 연동
# 백엔드 공지 API(API-NTC-01/02)는 세션이 필수이므로
#   쿼리에 session_id, 헤더에 Authorization: Bearer {session_token} 을 요구한다.
# 응답은 snake_case 이고 category 가 {code, label} 객체이므로
# 모델이 쓰는 camelCase 형식(noticeId, versionNo, category, summary ...)으로 변환한다.
# ============================================================
def _backend_notice_headers(session_token: str | None) -> dict:
    # 대화의 세션 토큰 + 단말 키(X-Kiosk-Key)를 함께 보낸다 (backend_client.auth_headers)
    headers = auth_headers()
    if session_token:
        headers["Authorization"] = f"Bearer {session_token}"
    return headers


def _to_model_notice_item(item: dict) -> dict:
    category = item.get("category")
    return {
        "noticeId": item["notice_id"],
        "versionNo": item["version_no"],
        "category": category.get("label") if isinstance(category, dict) else category,
        "title": item.get("title", ""),
        "summary": item.get("summary") or "",
        "publishStart": item.get("publish_start"),
        "asOf": item.get("as_of"),
    }


def fetch_notice_list(
    session_id: str | None = None,
    session_token: str | None = None,
):
    # 모의 데이터 사용
    if settings.use_mock:
        return get_mock_notices()

    # [백엔드 수정] 세션이 없으면 백엔드 공지 API 를 호출할 수 없으므로 빈 목록 반환
    if not session_id or not session_token:
        return []

    # 백엔드 연동
    response = requests.get(
        f"{settings.backend_base_url}/notices",
        # [백엔드 수정] 명세 v15: 세션은 Authorization 헤더만으로 확인한다(session_id 쿼리 불필요).
        # 기본 4개씩 주므로 모델이 목록 전체를 보도록 limit 를 크게 보낸다.
        params={"limit": 20},
        headers=_backend_notice_headers(session_token),
        timeout=settings.backend_timeout
    )

    check_response(response)  # [AI 수정] 260925
    # response.raise_for_status()

    return [_to_model_notice_item(i) for i in response.json().get("items", [])]


# 공지 내용 불러오기
def get_mock_notice_versions(notice_id: str):
    notice = next(
        (
            n for n in MOCK_NOTICE_LIST
            if n["notice_id"] == notice_id
        ),
        None,
    )

    version = MOCK_NOTICE_VERSIONS.get(notice_id)

    if not notice or not version:
        return None

    return {
        "noticeId": notice["notice_id"],
        "versionNo": version["version_no"],
        "category": notice["category"],
        "providerOrg": notice["provider_org"],
        "publishStatus": notice["publish_status"],

        "title": version["title"],
        "originalText": version["original_text"],
        "easyDescription": version["easy_description"],
        "infoType": version["info_type"],
        "source": version["source"],
        "asOf": version["as_of"],

        "eventDate": version["event_date"],
        "eventPlace": version["event_place"],
        "applicationDeadline": version["application_deadline"],
        "preparation": version["preparation"],
        "cost": version["cost"],
        "contact": version["contact"],
        "operatingHours": version["operating_hours"],
        "targetConditions": version["target_conditions"],
        "howToApply": version["how_to_apply"],
        "reviewStatus": version["review_status"],
        "reviewed_by_account_id": version["reviewed_by_account_id"],
        "reviewed_at": version["reviewed_at"],
        "created_at": version["created_at"],
    }

# [백엔드 수정] session_id / session_token 인자 추가 (백엔드 공지 API 인증용, 기본값 None 이라 기존 호출과 호환)
def fetch_notice_detail(
    notice_id: str,
    session_id: str | None = None,
    session_token: str | None = None,
):
    # 모의 데이터 사용
    if settings.use_mock:
        return get_mock_notice_versions(notice_id)

    # [백엔드 수정] 상세 조회는 version_no 가 필수라서 목록에서 해당 공지의 버전을 먼저 찾는다.
    notice = next(
        (n for n in fetch_notice_list(session_id, session_token)
         if n["noticeId"] == notice_id),
        None,
    )
    if notice is None:
        return None

    # 백엔드 연동
    response = requests.get(
        f"{settings.backend_base_url}/notices/{notice_id}",
        params={"version_no": notice["versionNo"]},  # [백엔드 수정] session_id 쿼리 불필요(헤더로 확인)
        headers=_backend_notice_headers(session_token),
        timeout=settings.backend_timeout
    )
    # [백엔드 수정] 410(공지 내려감) 등은 '없는 공지'로 처리
    check_response(response)  # [AI 수정] 260925
    # if response.status_code in (404, 410):
    #     return None
    # response.raise_for_status()

    d = response.json()
    category = d.get("category")
    return {
        "noticeId": d["notice_id"],
        "versionNo": d["version_no"],
        "category": category.get("label") if isinstance(category, dict) else category,
        "providerOrg": d.get("provider_org"),
        "title": d.get("title"),
        "originalText": d.get("original_text"),
        "easyDescription": d.get("easy_description"),
        "asOf": d.get("as_of"),
    }