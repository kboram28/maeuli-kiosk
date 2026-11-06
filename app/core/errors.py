# 백엔드 담당 로그
"""오류 응답 (명세서 v14 2장).

형식: error_code(필수) · message(필수, 개발·운영자용) · next_action(필수)
      · user_sentences(키오스크 API, 25자 이내 문장 배열)
      · field_errors · latest_version · details (선택)
next_action: reprompt · connect_operator · retry · none
예외: SESSION_INVALID, SPEECH_SYNTHESIS_FAILED는 user_sentences를 보내지 않습니다.
"""
import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.core.access_log import note_error  # [AI 추가] 261106 [http] 요청 로그에 오류 코드

SOURCE = "app/core/errors.py"

logger = logging.getLogger(__name__)

class AppError(Exception):
    def __init__(
        self,
        error_code: str,
        status_code: int,
        message: str,
        next_action: str,
        user_sentences: list[str] | None = None,
        *,
        details: dict | None = None,
        field_errors: list[dict] | None = None,
        latest_version: int | None = None,
    ):
        self.error_code = error_code
        self.status_code = status_code
        self.message = message
        self.next_action = next_action
        self.user_sentences = user_sentences
        self.details = details
        self.field_errors = field_errors
        self.latest_version = latest_version

    def body(self) -> dict:
        data = {
            "error_code": self.error_code,
            "message": self.message,
            "next_action": self.next_action,
        }
        if self.user_sentences is not None:
            data["user_sentences"] = self.user_sentences
        if self.field_errors:
            data["field_errors"] = self.field_errors
        if self.latest_version is not None:
            data["latest_version"] = self.latest_version
        if self.details:
            data["details"] = self.details
        return data


# ── 자주 쓰는 오류 (명세서 2.3 오류 코드표) ──────────────────
def session_invalid() -> AppError:
    return AppError("SESSION_INVALID", 401, "세션이 없거나 이미 종료됨", "none")


def device_unauthorized() -> AppError:
    return AppError("DEVICE_UNAUTHORIZED", 401, "단말 키가 없거나 폐기된 키",
                    "connect_operator", ["담당자에게 말씀해 주세요."])


# ── 관리자 API 공통 오류 (명세 v15 2.4) ──────────────────────
def admin_token_expired() -> AppError:
    return AppError("ADMIN_TOKEN_EXPIRED", 401, "관리자 토큰이 없거나 만료됨", "none")


def account_disabled() -> AppError:
    return AppError("ACCOUNT_DISABLED", 403, "폐기되었거나 권한이 회수된 계정", "none")


def permission_denied() -> AppError:
    return AppError("PERMISSION_DENIED", 403, "역할 또는 행위 권한이 없음", "none")


def member_only() -> AppError:
    """비회원(본인 확인 전) 세션이 회원 전용 기능을 호출했을 때."""
    # 명세 v15 2.3: IDENTITY_NOT_VERIFIED (403) — 본인 확인 전이라 개인 조회·저장 불가
    return AppError("IDENTITY_NOT_VERIFIED", 403, "본인 확인 전이라 개인 조회·저장 불가", "reprompt",
                    ["본인 확인을 하시면", "이용할 수 있어요."])


def validation_failed(field_errors: list[dict],
                      message: str = "필수값 누락 또는 형식 오류") -> AppError:
    return AppError("VALIDATION_FAILED", 400, message, "reprompt",
                    ["입력한 내용을 다시 확인해 주세요."], field_errors=field_errors)

def notice_unavailable(
    latest_version: int | None = None,
) -> AppError:
    return AppError(
        "NOTICE_UNAVAILABLE",
        410,
        "요청한 공지를 확인할 수 없습니다.",
        "none",   # 다시 시도해도 소용없다. 화면은 공지 목록으로 안내한다 (Figma P-06)
        ["지금은 볼 수 없는 공지예요.", "다른 공지를 보여드릴게요."],
        latest_version=latest_version,
    )

_http_logger = logging.getLogger("uvicorn.error")  # [AI 추가] 261106 [http error] 를 docker 로그에 (다른 timing 줄과 같은 로거)

def _log_error_response(request: Request, err: AppError, extra: str = "") -> None:  # [AI 추가] 261106
    """오류 응답마다 한 줄: 상태 코드·오류 코드·경로·개발용 메시지(고정 문장).
    요청 본문·사용자 입력은 남기지 않는다. 같은 요청의 [http] 줄(app/core/access_log.py)에도 error= 가 붙는다."""
    note_error(err.error_code)
    # [백엔드 수정] 261106 예상 못 한 오류는 요청 기록 미들웨어 바깥에서 처리되므로 API 를 직접 넘긴다 (app/core/log_context.py)
    # 로그에 한글을 남기지 않는다. 한글 메시지는 오류 코드로 내용을 알 수 있어 "-" 로 찍는다.
    message = err.message if err.message.isascii() else "-"
    _http_logger.info(f"[http error] %d %s %s %s | %s%s ({SOURCE})", err.status_code, err.error_code, request.method,
                      request.url.path, message, extra, extra={"api": f"{request.method} {request.url.path}"})


def register_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def handle_app_error(request: Request, exc: AppError):
        _log_error_response(request, exc)  # [AI 추가] 261106
        return JSONResponse(status_code=exc.status_code, content=exc.body())

    @app.exception_handler(RequestValidationError)
    async def handle_validation(request: Request, exc: RequestValidationError):
        field_errors = [
            {"field": ".".join(str(p) for p in e["loc"]
                               if p not in ("body", "query", "path", "header")),
             "reason": e["type"]}
            for e in exc.errors()
        ]
        err = validation_failed(field_errors)
        # [AI 추가] 261106 어느 칸이 왜 틀렸는지만 (값은 남기지 않는다)
        _log_error_response(request, err, " | " + ", ".join(f"{f['field']}:{f['reason']}" for f in field_errors))
        return JSONResponse(status_code=400, content=err.body())

    @app.exception_handler(StarletteHTTPException)
    async def handle_http(request: Request, exc: StarletteHTTPException):
        if exc.status_code == 404:
            err = AppError("RESOURCE_NOT_FOUND", 404, "대상 자료가 없음", "retry",
                           ["찾는 내용이 없어요."])
        elif exc.status_code == 401:
            err = session_invalid()
        else:
            err = AppError("VALIDATION_FAILED", exc.status_code, str(exc.detail),
                           "reprompt", ["입력한 내용을 다시 확인해 주세요."])
        _log_error_response(request, err)  # [AI 추가] 261106
        return JSONResponse(status_code=err.status_code, content=err.body())

    @app.exception_handler(Exception)
    async def handle_unexpected(request: Request, exc: Exception):
        # 개인 정보·비밀번호가 남지 않도록 요청 본문은 기록하지 않습니다
        # [백엔드 수정] 261106 역할·API 는 자동 표시(app/core/log_context.py), 예외 메시지·위치는 뒤따르는 traceback 에
        logger.exception("[unhandled_error] error=%s", type(exc).__name__,
                         extra={"api": f"{request.method} {request.url.path}"})
        err = AppError("INTERNAL_ERROR", 500, "예상하지 못한 서버 오류", "retry",
                       ["잠시 문제가 생겼어요.", "조금 뒤 다시 해 주세요."])
        _log_error_response(request, err, f" | {type(exc).__name__}")  # [AI 추가] 261106 예외 종류만 (traceback 은 위 logger.exception)
        return JSONResponse(status_code=500, content=err.body())