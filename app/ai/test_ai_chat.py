import uuid

from app.ai.runtime import chat_once
from app.ai.mocks.auth import (
    mock_authenticate_user,
    mock_fetch_user_profile,
)


def main():
    auth = mock_authenticate_user(0)

    authenticated_user = mock_fetch_user_profile(
        auth["member_id"]
    )

    thread_id = f"village-demo-{uuid.uuid4()}"

    print("마을 소식 Mock 테스트를 시작합니다.")
    print(f"{authenticated_user['name']} 님 환영합니다.")
    print("예: '마을 소식 보여줘' / '첫 번째 거' / '누가 받을 수 있어?' / '언제까지야?'")
    print("종료 예: '그만하자' / '끝' / '수고혀'")
    print()

    while True:
        text = input("사용자 > ").strip()

        if not text:
            continue

        result = chat_once(
            member_id=auth["member_id"],
            text=text,
            thread_id=thread_id,
            session_token=auth["session_token"],
            user_profile=authenticated_user,
        )

        print(f"AI > {result.get('response')}")
        print()

        if result.get("should_end"):
            break


if __name__ == "__main__":
    main()
