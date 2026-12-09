"""JWT access tokens, role checks and service-to-service authentication."""

import hmac
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime, timedelta
from functools import lru_cache
from typing import Annotated, Literal, Self
from uuid import UUID

import jwt
from fastapi import Depends
from fastapi.security import APIKeyHeader, HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, ConfigDict, Field, SecretStr, ValidationError, model_validator
from pydantic_settings import BaseSettings

from homecare_shared.exceptions import ForbiddenError, UnauthorizedError

ALGORITHM = "HS256"
ISSUER = "homecare-os"
INTERNAL_KEY_HEADER = "X-Internal-Service-Key"
DEV_SECRET_MARKER = "dev-only"


class AuthSettings(BaseSettings):
    environment: Literal["development", "test", "staging", "production"] = "development"
    jwt_secret: SecretStr = Field(min_length=32)
    jwt_access_ttl_seconds: int = Field(default=3600, gt=0)
    internal_service_key: SecretStr = Field(min_length=32)

    @model_validator(mode="after")
    def _reject_dev_secrets_in_production(self) -> Self:
        if self.environment == "production":
            for name in type(self).model_fields:
                value = getattr(self, name)
                text = value.get_secret_value() if isinstance(value, SecretStr) else str(value)
                if DEV_SECRET_MARKER in text:
                    raise ValueError(f"{name} still has its development value")
        return self


@lru_cache
def get_auth_settings() -> AuthSettings:
    return AuthSettings()  # type: ignore[call-arg]  # populated from the environment


class CurrentUser(BaseModel):
    model_config = ConfigDict(frozen=True)

    user_id: UUID
    role: str = Field(min_length=1)
    phone: str = Field(min_length=1)


def create_access_token(user: CurrentUser, expires_in: timedelta | None = None) -> str:
    settings = get_auth_settings()
    now = datetime.now(UTC)
    ttl = timedelta(seconds=settings.jwt_access_ttl_seconds) if expires_in is None else expires_in
    claims = {
        "iss": ISSUER,
        "sub": str(user.user_id),
        "role": user.role,
        "phone": user.phone,
        "iat": now,
        "exp": now + ttl,
    }
    return jwt.encode(claims, settings.jwt_secret.get_secret_value(), algorithm=ALGORITHM)


def verify_access_token(token: str) -> CurrentUser:
    try:
        claims = jwt.decode(
            token,
            get_auth_settings().jwt_secret.get_secret_value(),
            algorithms=[ALGORITHM],
            issuer=ISSUER,
            options={"require": ["iss", "sub", "iat", "exp"]},
        )
        return CurrentUser(
            user_id=claims["sub"], role=claims.get("role"), phone=claims.get("phone")
        )
    except jwt.ExpiredSignatureError as exc:
        raise _unauthorized("Access token has expired", "TOKEN_EXPIRED") from exc
    except (jwt.PyJWTError, ValidationError) as exc:
        raise _unauthorized("Access token is invalid", "TOKEN_INVALID") from exc


def _unauthorized(message: str, error_code: str) -> UnauthorizedError:
    return UnauthorizedError(
        message, error_code=error_code, headers={"WWW-Authenticate": "Bearer"}
    )


_bearer = HTTPBearer(auto_error=False)
_internal_key = APIKeyHeader(name=INTERNAL_KEY_HEADER, auto_error=False)


async def get_current_user(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
) -> CurrentUser:
    if credentials is None:
        raise _unauthorized("A bearer token is required", "UNAUTHORIZED")
    return verify_access_token(credentials.credentials)


def require_roles(*roles: str) -> Callable[..., Awaitable[CurrentUser]]:
    """Dependency that returns the user, or fails with 403 unless the role matches."""
    if not roles:
        raise ValueError("require_roles needs at least one role")
    allowed = frozenset(roles)

    async def dependency(user: Annotated[CurrentUser, Depends(get_current_user)]) -> CurrentUser:
        if user.role not in allowed:
            raise ForbiddenError(details={"required_roles": sorted(allowed)})
        return user

    return dependency


async def verify_internal_service_key(
    key: Annotated[str | None, Depends(_internal_key)],
) -> None:
    """Guard for /internal/* routes, which the gateway never exposes."""
    expected = get_auth_settings().internal_service_key.get_secret_value()
    if key is None or not hmac.compare_digest(key.encode(), expected.encode()):
        raise UnauthorizedError(
            "A valid internal service key is required", error_code="INVALID_SERVICE_KEY"
        )
