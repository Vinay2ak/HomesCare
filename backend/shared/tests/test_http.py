import json
import logging

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

from homecare_shared.exceptions import ConflictError, register_exception_handlers
from homecare_shared.logging import JsonFormatter, RequestLoggingMiddleware

app = FastAPI()
app.add_middleware(RequestLoggingMiddleware)
register_exception_handlers(app)


@app.get("/crash")
async def crash() -> None:
    raise RuntimeError("secret internals")


@app.get("/conflict")
async def conflict() -> None:
    raise ConflictError("Already funded", error_code="ALREADY_FUNDED", details={"id": 1})


@app.get("/teapot")
async def teapot() -> None:
    raise HTTPException(418, "short and stout")


@app.get("/items/{item_id}")
async def item(item_id: int) -> int:
    return item_id


client = TestClient(app)


@pytest.mark.parametrize(
    ("path", "status", "code"),
    [
        ("/crash", 500, "INTERNAL_ERROR"),
        ("/conflict", 409, "ALREADY_FUNDED"),
        ("/teapot", 418, "IM_A_TEAPOT"),
        ("/missing", 404, "NOT_FOUND"),
        ("/items/abc", 422, "VALIDATION_ERROR"),
    ],
)
def test_error_envelope(path: str, status: int, code: str) -> None:
    response = client.get(path, headers={"X-Request-ID": "req-1"})
    body = response.json()
    assert response.status_code == status
    assert set(body) == {"error_code", "message", "details", "request_id"}
    assert body["error_code"] == code
    assert body["request_id"] == response.headers["X-Request-ID"] == "req-1"
    assert "secret internals" not in response.text


def test_malformed_request_id_is_replaced() -> None:
    response = client.get("/items/1", headers={"X-Request-ID": "bad id {}"})
    assert len(response.headers["X-Request-ID"]) == 32


def test_request_log_is_json_with_required_fields(caplog: pytest.LogCaptureFixture) -> None:
    lines: list[str] = []

    class Capture(logging.Handler):
        def emit(self, record: logging.LogRecord) -> None:
            lines.append(self.format(record))

    handler = Capture()
    handler.setFormatter(JsonFormatter("svc"))
    request_logger = logging.getLogger("homecare.request")
    request_logger.addHandler(handler)
    try:
        with caplog.at_level("INFO", logger="homecare.request"):
            client.get("/items/1", headers={"X-Request-ID": "req-2"})
    finally:
        request_logger.removeHandler(handler)

    entry = json.loads(lines[-1])
    assert entry["duration_ms"] >= 0
    assert {k: entry[k] for k in ("service", "request_id", "method", "path", "status_code")} == {
        "service": "svc", "request_id": "req-2", "method": "GET", "path": "/items/1",
        "status_code": 200,
    }
