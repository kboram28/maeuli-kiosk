# [AI 추가] 261106
# 백엔드 담당 로그
# 요청마다 docker 로그 한 줄: 메서드·경로·HTTP 상태 코드·처리 시간·세션·오류 코드·요청ID·발화ID
#   [http] POST /api/ai/chat 200 0.64s session=8fd30612 rid=r-1a2b3c4d5e6f
#   [http] POST /api/sessions/…/identity/verification/face 423 0.12s session=8fd30612 error=IDENTITY_LOCKED rid=-
# 오류 응답의 자세한 이유(메시지·필드)는 app/core/errors.py 의 [http error] 줄에 따로 남긴다.
# 요청·응답 본문은 남기지 않는다 (개인 정보·비밀번호·얼굴 값이 섞일 수 있어서).
import logging
import re
import time
from contextvars import ContextVar

from app.ai.perf_log import clean_trace_id  # [백엔드 추가] 261106 — Front 회신: [http] 줄에 X-Trace-Id도 같이
from app.core.log_context import reset_api, set_api  # [백엔드 추가] 261106

logger =logging.getLogger("uvicorn.error")  # [ai/chat timing] 등과 같은 로거

# 미들웨어가 요청마다 빈 dict 를 넣고, 안쪽(세션 확인·오류 처리)이 그 dict 에 값을 채운다.
# call_next 안쪽은 컨텍스트가 복사되어 실행되므로 ContextVar 값 자체가 아니라 같은 dict 를 고쳐야 바깥에서 보인다.
_current: ContextVar[dict | None] = ContextVar("access_log_info", default=None)
_SESSION_IN_PATH = re.compile(r"/sessions/([0-9a-fA-F-]{8})")

SOURCE = "app/core/access_log.py"

def note_session(session_id) -> None:
    """세션 확인이 끝난 요청이면 세션 앞 8자리를 남긴다 (app/core/kiosk.py _touch)."""
    info = _current.get()
    if info is not None and session_id:
        info["session"] = str(session_id)[:8]


def note_error(error_code: str) -> None:
    """오류 응답이면 오류 코드를 남긴다 (app/core/errors.py)."""
    info = _current.get()
    if info is not None:
        info["error"] = error_code


async def access_log_middleware(request, call_next):
    info: dict = {}
    token = _current.set(info)
    api_token = set_api(request.method, request.url.path)  # [백엔드 추가] 261106 이 요청 안의 모든 로그에 API 표시 (app/core/log_context.py)
    t0 = time.perf_counter()
    status = 500
    try:
        response = await call_next(request)
        status = response.status_code
        return response
    finally:
        _current.reset(token)
        path = request.url.path + (f"?{request.url.query}" if request.url.query else "")
        session = info.get("session")
        if not session:
            m = _SESSION_IN_PATH.search(request.url.path)
            session = m.group(1) if m else None
        # [백엔드 추가] 261106 — Front 회신: 요청마다 X-Request-Id(필수, 없으면 "-")·X-Trace-Id(있으면만) 같이 남김
        request_id = request.headers.get("X-Request-Id") or "-"
        trace_id = clean_trace_id(request.headers.get("X-Trace-Id"))
        logger.info(f"[http] %s %s %d %.2fs%s%s rid=%s%s ({SOURCE})", request.method, path, status, time.perf_counter() - t0,
                    f" session={session}" if session else "",
                    f" error={info['error']}" if info.get("error") else "",
                    request_id,
                    f" trace={trace_id}" if trace_id else "")
        reset_api(api_token)  # [백엔드 추가] 261106 위 [http] 줄까지 API 가 찍힌 뒤에 지운다
