from datetime import UTC, datetime, timedelta
from typing import Annotated
from uuid import uuid4

import jwt
import pytest
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient
from pydantic import ValidationError

from homecare_shared.auth import (
    AuthSettings,
    CurrentUser,
    create_access_token,
    get_auth_settings,
    get_current_user,
    require_roles,
    verify_internal_service_key,
)
from homecare_shared.exceptions import register_exception_handlers

USER = CurrentUser(user_id=uuid4(), role="homeowner", phone="+910000000001")

app = FastAPI()
register_exception_handlers(app)


@app.get("/me")
async def me(user: Annotated[CurrentUser, Depends(get_current_user)]) -> CurrentUser:
    return user


@app.get("/admin", dependencies=[Depends(require_roles("admin"))])
async def admin() -> None: ...


@app.get("/internal", dependencies=[Depends(verify_internal_service_key)])
async def internal() -> None: ...


client = TestClient(app)


def bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def forge(secret: str | None = None, algorithm: str = "HS256", **overrides: object) -> str:
    now = datetime.now(UTC)
    claims = {
        "iss": "homecare-os", "sub": str(USER.user_id), "role": "admin", "phone": "1",
        "iat": now, "exp": now + timedelta(hours=1),
    } | overrides
    key = secret if secret is not None else get_auth_settings().jwt_secret.get_secret_value()
    return jwt.encode({k: v for k, v in claims.items() if v is not None}, key, algorithm=algorithm)


def test_token_round_trip() -> None:
    response = client.get("/me", headers=bearer(create_access_token(USER)))
    assert response.status_code == 200
    assert CurrentUser(**response.json()) == USER


def test_missing_token() -> None:
    response = client.get("/me")
    assert response.status_code == 401
    assert response.headers["WWW-Authenticate"] == "Bearer"


def test_expired_token() -> None:
    token = create_access_token(USER, expires_in=timedelta(seconds=-1))
    response = client.get("/me", headers=bearer(token))
    assert (response.status_code, response.json()["error_code"]) == (401, "TOKEN_EXPIRED")


@pytest.mark.parametrize(
    "token",
    [
        "garbage",
        forge(secret="x" * 40),
        forge(secret="", algorithm="none"),
        forge(iss="someone-else"),
        forge(exp=None),
        forge(sub="not-a-uuid"),
        forge(role=None),
    ],
    ids=["garbage", "wrong-key", "alg-none", "issuer", "no-exp", "bad-sub", "no-role"],
)
def test_invalid_tokens(token: str) -> None:
    response = client.get("/me", headers=bearer(token))
    assert (response.status_code, response.json()["error_code"]) == (401, "TOKEN_INVALID")


def test_require_roles() -> None:
    admin_user = USER.model_copy(update={"role": "admin"})
    assert client.get("/admin", headers=bearer(create_access_token(admin_user))).status_code == 200
    response = client.get("/admin", headers=bearer(create_access_token(USER)))
    assert (response.status_code, response.json()["error_code"]) == (403, "FORBIDDEN")


def test_internal_service_key() -> None:
    key = get_auth_settings().internal_service_key.get_secret_value()
    assert client.get("/internal", headers={"X-Internal-Service-Key": key}).status_code == 200
    assert client.get("/internal", headers={"X-Internal-Service-Key": "no"}).status_code == 401
    assert client.get("/internal").status_code == 401


def test_production_rejects_development_secrets() -> None:
    with pytest.raises(ValidationError, match="development value"):
        AuthSettings(
            environment="production", jwt_secret="dev-only-" + "x" * 40,
            internal_service_key="y" * 40,
        )
