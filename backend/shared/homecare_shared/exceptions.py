"""Standard API error body and the handlers that produce it."""

import logging
from collections.abc import Mapping
from http import HTTPStatus
from typing import Any

from fastapi import FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from starlette.exceptions import HTTPException as StarletteHTTPException

from homecare_shared.context import get_request_id

logger = logging.getLogger(__name__)


class ErrorResponse(BaseModel):
    error_code: str
    message: str
    details: Any | None = None
    request_id: str | None = None


class AppError(Exception):
    """Base for expected failures. Subclass it, or raise it with overrides."""

    status_code: int = 400
    error_code: str = "BAD_REQUEST"
    message: str = "The request could not be processed"

    def __init__(
        self,
        message: str | None = None,
        *,
        status_code: int | None = None,
        error_code: str | None = None,
        details: Any | None = None,
        headers: Mapping[str, str] | None = None,
    ) -> None:
        self.message = message or self.message
        self.status_code = status_code or self.status_code
        self.error_code = error_code or self.error_code
        self.details = details
        self.headers = dict(headers) if headers else None
        super().__init__(self.message)


class UnauthorizedError(AppError):
    status_code = 401
    error_code = "UNAUTHORIZED"
    message = "Authentication is required"


class ForbiddenError(AppError):
    status_code = 403
    error_code = "FORBIDDEN"
    message = "You do not have permission to perform this action"


class NotFoundError(AppError):
    status_code = 404
    error_code = "NOT_FOUND"
    message = "Resource not found"


class ConflictError(AppError):
    status_code = 409
    error_code = "CONFLICT"
    message = "The request conflicts with the current state"


def error_response(
    status_code: int,
    error_code: str,
    message: str,
    *,
    details: Any | None = None,
    headers: Mapping[str, str] | None = None,
    request_id: str | None = None,
) -> JSONResponse:
    body = ErrorResponse(
        error_code=error_code,
        message=message,
        details=jsonable_encoder(details),
        request_id=request_id or get_request_id(),
    )
    return JSONResponse(body.model_dump(), status_code=status_code, headers=headers)


def internal_error_response(request_id: str | None = None) -> JSONResponse:
    return error_response(
        500, "INTERNAL_ERROR", "An unexpected error occurred", request_id=request_id
    )


async def _handle_app_error(_: Request, exc: AppError) -> JSONResponse:
    return error_response(
        exc.status_code, exc.error_code, exc.message, details=exc.details, headers=exc.headers
    )


async def _handle_http_exception(_: Request, exc: StarletteHTTPException) -> JSONResponse:
    try:
        status = HTTPStatus(exc.status_code)
        error_code, phrase = status.name, status.phrase
    except ValueError:
        error_code, phrase = f"HTTP_{exc.status_code}", "Request failed"
    is_text = isinstance(exc.detail, str)
    return error_response(
        exc.status_code,
        error_code,
        exc.detail if is_text else phrase,
        details=None if is_text else exc.detail,
        headers=exc.headers,
    )


async def _handle_validation_error(_: Request, exc: RequestValidationError) -> JSONResponse:
    # Pydantic's "input" is left out: it would echo submitted secrets back.
    details = [
        {"loc": list(err["loc"]), "message": err["msg"], "type": err["type"]}
        for err in exc.errors()
    ]
    return error_response(422, "VALIDATION_ERROR", "Request validation failed", details=details)


async def _handle_unexpected(request: Request, exc: Exception) -> JSONResponse:
    # RequestLoggingMiddleware normally answers first; this covers apps without it.
    logger.error("unhandled exception", exc_info=exc)
    return internal_error_response(getattr(request.state, "request_id", None))


def register_exception_handlers(app: FastAPI) -> None:
    app.add_exception_handler(AppError, _handle_app_error)  # type: ignore[arg-type]
    app.add_exception_handler(StarletteHTTPException, _handle_http_exception)  # type: ignore[arg-type]
    app.add_exception_handler(RequestValidationError, _handle_validation_error)  # type: ignore[arg-type]
    app.add_exception_handler(Exception, _handle_unexpected)


# Pass as FastAPI(responses=...), so the schema shows the real error body in
# place of FastAPI's default one.
ERROR_RESPONSES: dict[int | str, dict[str, Any]] = {
    422: {"model": ErrorResponse, "description": "Validation error"},
    "default": {"model": ErrorResponse, "description": "Error"},
}
