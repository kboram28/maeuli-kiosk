import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

logger = logging.getLogger(__name__)


class AppError(Exception):
    """업무 오류. 명세서 2.3 오류 코드표의 코드를 사용."""

    def __init__(self, error_code: str, message: str,
                 status_code: int = 400, details: dict | None = None):
        self.error_code = error_code
        self.message = message
        self.status_code = status_code
        self.details = details or {}


def _body(error_code: str, message: str, details: dict | None = None) -> dict:
    return {"error_code": error_code, "message": message, "details": details or {}}


def register_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def handle_app_error(request: Request, exc: AppError):
        return JSONResponse(status_code=exc.status_code,
                            content=_body(exc.error_code, exc.message, exc.details))

    @app.exception_handler(RequestValidationError)
    async def handle_validation(request: Request, exc: RequestValidationError):
        fields = [".".join(str(p) for p in e["loc"][1:]) for e in exc.errors()]
        return JSONResponse(status_code=400,
                            content=_body("VALIDATION_FAILED",
                                          "입력값을 다시 확인해 주세요.", {"fields": fields}))

    @app.exception_handler(StarletteHTTPException)
    async def handle_http(request: Request, exc: StarletteHTTPException):
        mapping = {401: "SESSION_INVALID", 403: "PERMISSION_DENIED", 404: "NOT_FOUND"}
        code = mapping.get(exc.status_code, "REQUEST_FAILED")
        return JSONResponse(status_code=exc.status_code,
                            content=_body(code, str(exc.detail)))

    @app.exception_handler(Exception)
    async def handle_unexpected(request: Request, exc: Exception):
        # 발화 원문 등이 로그에 통째로 남지 않도록 본문은 기록하지 않습니다.
        logger.exception("unhandled error at %s %s", request.method, request.url.path)
        return JSONResponse(status_code=500,
                            content=_body("INTERNAL_ERROR", "잠시 후 다시 시도해 주세요."))