"""Refresh tokens: random, stored as hashes in Redis, and sent as an httpOnly cookie.

Each refresh issues a new token. The old one stays valid for a few seconds, so
two browser tabs that refresh together do not sign the user out.
"""

import hashlib
import secrets
from uuid import UUID

from fastapi import Response
from redis.asyncio import Redis

from app.config import get_settings

REFRESH_COOKIE = "hc_refresh"
REFRESH_SECONDS = 30 * 24 * 3600
ROTATION_GRACE_SECONDS = 30


def _key(token: str) -> str:
    return f"core:refresh:{hashlib.sha256(token.encode()).hexdigest()}"


def _cookie_options() -> dict[str, object]:
    settings = get_settings()
    return {
        # As the browser sees it, through the web app and the gateway.
        "path": f"/api/{settings.db_schema}/auth",
        "httponly": True,
        # The web app passes the login calls on from its own address, so this never has to
        # leave with a request from another site.
        "samesite": "strict",
        "secure": settings.web_base_url.startswith("https://"),
    }


async def start_session(redis: Redis, response: Response, user_id: UUID) -> None:
    token = secrets.token_urlsafe(32)
    await redis.set(_key(token), str(user_id), ex=REFRESH_SECONDS)
    response.set_cookie(REFRESH_COOKIE, token, max_age=REFRESH_SECONDS, **_cookie_options())  # type: ignore[arg-type]


async def retire_token(redis: Redis, token: str) -> UUID | None:
    """Return the token's user, or None if it is unknown or has expired."""
    user_id = await redis.get(_key(token))
    if user_id is None:
        return None
    # LT keeps an already retired token from being extended by using it again.
    await redis.expire(_key(token), ROTATION_GRACE_SECONDS, lt=True)
    return UUID(user_id)


async def end_session(redis: Redis, response: Response, token: str | None) -> None:
    if token:
        await redis.delete(_key(token))
    response.delete_cookie(REFRESH_COOKIE, **_cookie_options())  # type: ignore[arg-type]
