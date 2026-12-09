from collections.abc import AsyncIterator
from typing import Annotated

from fastapi import Depends, Header, Request
from fastapi.responses import JSONResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.ext.asyncio import AsyncSession

from app.services.escrow import Actor, Result
from homecare_shared.auth import (
    INTERNAL_KEY_HEADER,
    CurrentUser,
    get_current_user,
    require_roles,
    verify_internal_service_key,
)


async def get_session(request: Request) -> AsyncIterator[AsyncSession]:
    """Handlers commit explicitly; anything uncommitted is rolled back."""
    async with AsyncSession(request.app.state.engine, expire_on_commit=False) as session:
        yield session


async def get_user_actor(user: Annotated[CurrentUser, Depends(get_current_user)]) -> Actor:
    return Actor(user.user_id, user.role)


async def get_admin_actor(user: Annotated[CurrentUser, Depends(require_roles("admin"))]) -> Actor:
    return Actor(user.user_id, user.role)


async def get_user_or_service_actor(
    credentials: Annotated[
        HTTPAuthorizationCredentials | None, Depends(HTTPBearer(auto_error=False))
    ],
    service_key: Annotated[str | None, Header(alias=INTERNAL_KEY_HEADER, include_in_schema=False)] = None,
) -> Actor:
    if service_key is not None:
        await verify_internal_service_key(service_key)
        return Actor(None, "service")
    return await get_user_actor(await get_current_user(credentials))


Session = Annotated[AsyncSession, Depends(get_session)]
UserActor = Annotated[Actor, Depends(get_user_actor)]
AdminActor = Annotated[Actor, Depends(get_admin_actor)]
UserOrServiceActor = Annotated[Actor, Depends(get_user_or_service_actor)]
# Keys made by this service contain ":", which clients cannot send, so nobody
# can occupy one in advance.
IdempotencyKey = Annotated[
    str, Header(alias="Idempotency-Key", pattern=r"^[A-Za-z0-9_-]{8,128}$")
]


async def commit_and_respond(request: Request, session: AsyncSession, result: Result) -> JSONResponse:
    await session.commit()
    request.app.state.outbox_wake.set()
    headers = {"Idempotent-Replayed": "true"} if result.replayed else None
    return JSONResponse(result.content, status_code=result.status_code, headers=headers)
