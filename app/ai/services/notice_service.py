import requests

from app.core.config import settings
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

def fetch_notice_list():
    # 모의 데이터 사용
    if settings.use_mock:
        return get_mock_notices()

    # 백엔드 연동
    response = requests.get(
        f"{settings.backend_base_url}/notices",
        timeout=settings.backend_timeout
    )
    response.raise_for_status()
    return response.json()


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

def fetch_notice_detail(notice_id: str):
    # 모의 데이터 사용
    if settings.use_mock:
        return get_mock_notice_versions(notice_id)

    # 백엔드 연동
    response = requests.get(
        f"{settings.backend_base_url}/notices/{notice_id}",
        timeout=settings.backend_timeout
    )
    response.raise_for_status()
    return response.json()