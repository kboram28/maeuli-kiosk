import requests

from app.core.config import settings
from app.ai.services.backend_client import (
    auth_headers,  # [백엔드 수정]
    check_response,  # [AI 추가] 260925 
)
from app.ai.mocks.mock_data import (
    MOCK_NOTICE_LIST,
    MOCK_NOTICE_VERSIONS,
    NOTICE_SOURCE_LOCAL_GOV,  # [AI 추가] 260929
    NOTICE_SOURCE_VILLAGE_HEAD,  # [AI 추가] 260929
)

# 공지 분류 코드 -> 이름 (백엔드 app/api/notice.py 의 CATEGORY_LABELS 와 같게 유지) [AI 추가] 260929
# 백엔드는 분류 이름(label)을 주므로 모의 데이터도 이름으로 맞춘다. "복지 공지만" 같은 분류 검색에 쓴다.
NOTICE_CATEGORY_LABELS = {
    "BUS": "버스 시간",
    "WELFARE": "복지 혜택",
    "NOTICE": "공지사항",
    "LOCAL": "지역별 소식",
}

# 공지 출처 코드 -> 이름. "이장님 공지만" 같은 출처 검색과 목록 안내에 쓴다 [AI 추가] 260929
NOTICE_SOURCE_LABELS = {
    NOTICE_SOURCE_LOCAL_GOV: "지자체",
    NOTICE_SOURCE_VILLAGE_HEAD: "마을이장",
}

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
            "category": NOTICE_CATEGORY_LABELS.get(notice["category"], notice["category"]),  # [AI 수정] 260929
            "noticeSource": notice["notice_source"],  # 지자체 / 마을이장 공지 구분 [AI 추가] 260929
            "title": version["title"],
            "summary": version["easy_description"],
            "providerOrg": notice["provider_org"],
            "publishStart": notice["publish_start"],
            "publishEnd": notice["publish_end"],
            "asOf": version["as_of"],
            "eventDate": version["event_date"],  # 공지 원문에 명시된 일정 [AI 추가] 260929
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


# 백엔드 응답의 공지 출처 (notice_source: "LOCAL_GOV" | "VILLAGE_HEAD", {code, label} 객체도 받음) [AI 추가] 260929
# 아직 백엔드가 주지 않으면 None (지자체·이장 어느 쪽인지 추측하지 않는다)
def _notice_source(item: dict) -> str | None:
    source = item.get("notice_source")
    return source.get("code") if isinstance(source, dict) else source

def _to_model_notice_item(item: dict) -> dict:
    category = item.get("category")
    return {
        "noticeId": item["notice_id"],
        "versionNo": item["version_no"],
        "category": category.get("label") if isinstance(category, dict) else category,
        "noticeSource": _notice_source(item),  # [AI 추가] 260929
        "title": item.get("title", ""),
        "summary": item.get("summary") or "",
        "publishStart": item.get("publish_start"),
        "asOf": item.get("as_of"),
        "eventDate": item.get("event_date"),  # 공지 원문에 명시된 일정 [AI 추가] 260929
    }


# 공지 검색 때 끝까지 넘겨 볼 최대 쪽 수 (한 쪽 20건) [AI 추가] 260929
NOTICE_MAX_PAGES = 10

def fetch_notice_list(
    session_id: str | None = None,
    session_token: str | None = None,
    fetch_all: bool = False,  # True: 최근 20건만이 아니라 다음 쪽까지 모두 가져온다 (공지 검색용) [AI 추가] 260929
):
    # 모의 데이터 사용
    if settings.use_mock:
        return get_mock_notices()

    # [백엔드 수정] 세션이 없으면 백엔드 공지 API 를 호출할 수 없으므로 빈 목록 반환
    if not session_id or not session_token:
        return []

    # 백엔드 연동
    items = []
    cursor = None

    for _ in range(NOTICE_MAX_PAGES if fetch_all else 1):  # [AI 수정] 260929
        response = requests.get(
            f"{settings.backend_base_url}/notices",
            # [백엔드 수정] 명세 v15: 세션은 Authorization 헤더만으로 확인한다(session_id 쿼리 불필요).
            # 기본 4개씩 주므로 모델이 목록 전체를 보도록 limit 를 크게 보낸다.
            params={"limit": 20, **({"cursor": cursor} if cursor else {})},
            headers=_backend_notice_headers(session_token),
            timeout=settings.backend_timeout
        )

        check_response(response)  # [AI 수정] 260925
        # response.raise_for_status()

        data = response.json()
        items.extend(_to_model_notice_item(i) for i in data.get("items", []))
        cursor = data.get("next_cursor")
        if not cursor:
            break

    return items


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
        "noticeSource": notice["notice_source"],  # 지자체 / 마을이장 공지 구분 [AI 추가] 260929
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
    version_no: int | None = None,  # 이미 아는 버전 (검색으로 찾은 오래된 공지는 최근 20건 목록에 없다) [AI 추가] 260929
):
    # 모의 데이터 사용
    if settings.use_mock:
        return get_mock_notice_versions(notice_id)

    # [백엔드 수정] 상세 조회는 version_no 가 필수라서 목록에서 해당 공지의 버전을 먼저 찾는다.
    if version_no is None:  # [AI 수정] 260929
        notice = next(
            (n for n in fetch_notice_list(session_id, session_token, fetch_all=True)
             if n["noticeId"] == notice_id),
            None,
        )
        if notice is None:
            return None
        version_no = notice["versionNo"]

    # 백엔드 연동
    response = requests.get(
        f"{settings.backend_base_url}/notices/{notice_id}",
        params={"version_no": version_no},  # [백엔드 수정] session_id 쿼리 불필요(헤더로 확인)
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
        "noticeSource": _notice_source(d),  # [AI 추가] 260929
        "providerOrg": d.get("provider_org"),
        "title": d.get("title"),
        "originalText": d.get("original_text"),
        "easyDescription": d.get("easy_description"),
        "source": d.get("source"),  # [AI 추가] 260929
        "asOf": d.get("as_of"),

        # 공지 상세 항목 (언제·어디·대상·준비 등). 모의 데이터 응답과 같은 키로 맞춘다 [AI 추가] 260929
        "eventDate": d.get("event_date"),
        "eventPlace": d.get("event_place"),
        "applicationDeadline": d.get("application_deadline"),
        "preparation": d.get("preparation"),
        "cost": d.get("cost"),
        "contact": d.get("contact"),
        "operatingHours": d.get("operating_hours"),
        "targetConditions": d.get("target_conditions"),
        "howToApply": d.get("how_to_apply"),
    }