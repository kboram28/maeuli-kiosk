

from typing import TypedDict, Optional
from app.ai.mocks.mock_data import (
    MOCK_USER_LIST, 
)


class AuthenticatedUserProfile(TypedDict):
    member_id: int
    village_id: int
    name: str
    birth_date: str
    gender: str
    registration_status: str


# 모의 사용자를 선택해서 백엔드 인증 성공 상태 흉내  # "이 사용자가 누구인가?"
def mock_authenticate_user(user_index: int = 0) -> dict:  # 모의 데이터용
    """
    Mock 인증:
    MOCK_USER_LIST에서 사용자를 선택해서
    백엔드 인증 성공 상태를 흉내 낸다.
    """
    user = MOCK_USER_LIST[user_index]

    return {
        "member_id": user["member_id"],
        "session_token": f"mock-session-{user['member_id']}",
    }

# 사용자 조회 함수
def mock_fetch_user_profile(member_id: int) -> AuthenticatedUserProfile:
    """
    Mock 회원정보 조회.
    인증이 완료된 member_id로 AI에 필요한 회원정보만 반환한다.
    """

    user = next(
        (
            user
            for user in MOCK_USER_LIST
            if user["member_id"] == member_id
        ),
        None
    )

    if user is None:
        raise ValueError(f"회원 정보를 찾을 수 없습니다. member_id={member_id}")

    return {
        "member_id": user["member_id"],
        "village_id": user["village_id"],
        "name": user["name"],
        "birth_date": user["birth_date"],
        "gender": user["gender"],
        "registration_status": user["registration_status"],
    }
