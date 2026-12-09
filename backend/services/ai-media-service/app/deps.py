from collections.abc import AsyncIterator
from typing import Annotated
from uuid import UUID

from fastapi import Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.services.storage import StorageService
from app.services.vision import VisionService
from homecare_shared.auth import CurrentUser, get_current_user
from homecare_shared.exceptions import AppError

HOUR_SECONDS = 3600


async def get_session(request: Request) -> AsyncIterator[AsyncSession]:
    """Handlers commit explicitly; anything uncommitted is rolled back."""
    async with AsyncSession(request.app.state.engine, expire_on_commit=False) as session:
        yield session


def get_storage(request: Request) -> StorageService:
    return request.app.state.storage


def get_vision(request: Request) -> VisionService:
    return request.app.state.vision


Session = Annotated[AsyncSession, Depends(get_session)]
AuthUser = Annotated[CurrentUser, Depends(get_current_user)]
Storage = Annotated[StorageService, Depends(get_storage)]
Vision = Annotated[VisionService, Depends(get_vision)]


async def limit_ai_usage(request: Request, user: AuthUser) -> None:
    await count_ai_usage(request, user.user_id)


async def count_ai_usage(request: Request, owner_id: UUID) -> None:
    """Every model call costs money, so each user, or job link, gets an hourly allowance."""
    key = f"ai:usage:{owner_id}"
    async with request.app.state.redis.pipeline(transaction=True) as pipe:
        pipe.incr(key)
        pipe.expire(key, HOUR_SECONDS, nx=True)
        pipe.ttl(key)
        count, _, ttl = await pipe.execute()
    if count > get_settings().ai_requests_per_hour:
        raise AppError(
            "You have reached the hourly limit for AI requests",
            status_code=429,
            error_code="AI_LIMIT_REACHED",
            headers={"Retry-After": str(ttl)},
        )
