# ============================================================
# [백엔드 연동 추가]
# 모델(AI)이 백엔드 API 를 호출할 때 공통으로 쓰는 도구
#  - 현재 대화의 세션 토큰을 모든 호출의 Authorization 헤더에 붙인다.
#    (회원 전용 API 는 이 토큰의 세션이 본인 확인을 마친 회원인지 검사한다)
#  - 백엔드 오류 응답(error_code, user_sentences)을 사용자에게 보여줄 문장으로 바꾼다.
# 세션 토큰은 /api/ai/chat 이 요청마다 설정한다.
# ============================================================
from contextvars import ContextVar

import requests

from app.ai.perf_log import trace_headers  # [AI 추가] 261027 AI-029 처리시간 계측

# 현재 대화의 세션 토큰. 비회원이어도 세션이 있으면 값이 있다.
current_session_token: ContextVar[str | None] = ContextVar(
    "current_session_token", default=None
)


# [인증 강화] 백엔드는 세션이 발급된 단말의 키(X-Kiosk-Key)도 함께 요구하므로, /ai/chat 이 받은 단말 키를 그대로 전달한다.
current_kiosk_key: ContextVar[str | None] = ContextVar(
    "current_kiosk_key", default=None
)


class BackendUserError(Exception):
    """백엔드가 사용자에게 알려 주라고 한 오류. message 를 그대로 응답 문장으로 쓴다."""

    def __init__(self, message: str, error_code: str | None = None):
        super().__init__(message)
        self.message = message
        self.error_code = error_code


class MemberOnlyError(BackendUserError):
    """비회원(본인 확인 전)이 회원 전용 기능을 요청함."""


def auth_headers() -> dict:
    headers = {}
    token = current_session_token.get()
    if token:
        headers["Authorization"] = f"Bearer {token}"
    kiosk_key = current_kiosk_key.get()
    if kiosk_key:
        headers["X-Kiosk-Key"] = kiosk_key
    headers.update(trace_headers())  # [AI 추가] 261027 같은 발화의 백엔드 처리시간을 묶는다 (계측 켤 때만 값이 있다)
    return headers


def check_response(response: requests.Response) -> requests.Response:
    """성공이면 그대로 돌려주고, 실패면 사용자용 오류(BackendUserError)로 바꿔 던진다."""
    if response.ok:
        return response

    try:
        body = response.json()
    except ValueError:
        body = {}

    code = body.get("error_code")
    sentences = body.get("user_sentences")
    message = " ".join(sentences) if sentences else None

    # [백엔드 수정] 명세 v15 의 오류 코드 이름은 IDENTITY_NOT_VERIFIED (예전 이름 MEMBER_ONLY 도 함께 인정)
    if code in ("IDENTITY_NOT_VERIFIED", "MEMBER_ONLY"):
        raise MemberOnlyError(
            message or "본인 확인을 하시면 이용할 수 있어요.", code
        )
    # [백엔드 수정] SESSION_INVALID(세션이 없거나 끊김)를 "본인 확인을 하시면 이용할 수 있어요"로
    # 뭉뚱그리면, 이미 본인 확인을 마친 사람에게도 마치 로그인을 안 한 것처럼 보이는 오해를 준다.
    # (실제 사례: 지원까지 마친 회원이 세션이 끊긴 순간 이 문장을 그대로 봄) 원인이 다르므로 문장도 다르게 한다.
    if response.status_code == 401 and code == "SESSION_INVALID":
        raise MemberOnlyError(
            message or "세션이 끊겼어요. 화면을 다시 시작해 주세요.", code
        )
    if message:
        raise BackendUserError(message, code)

    response.raise_for_status()
    return response
