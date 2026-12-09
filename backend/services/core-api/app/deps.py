from collections.abc import AsyncIterator
from typing import Annotated

from fastapi import Depends, Query, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import User
from homecare_shared.auth import CurrentUser, get_current_user, require_roles
from homecare_shared.exceptions import UnauthorizedError


async def get_session(request: Request) -> AsyncIterator[AsyncSession]:
    """Handlers commit explicitly; anything uncommitted is rolled back."""
    async with AsyncSession(request.app.state.engine, expire_on_commit=False) as session:
        yield session


Session = Annotated[AsyncSession, Depends(get_session)]
AuthUser = Annotated[CurrentUser, Depends(get_current_user)]
Limit = Annotated[int, Query(ge=1, le=100)]
Offset = Annotated[int, Query(ge=0, le=1_000_000)]


async def _resident(
    user: Annotated[CurrentUser, Depends(require_roles("homeowner", "tenant"))],
    session: Session,
) -> CurrentUser:
    """A valid token can outlive its user row, which new records must reference."""
    if await session.get(User, user.user_id) is None:
        raise UnauthorizedError("This user no longer exists", error_code="USER_NOT_FOUND")
    return user


Resident = Annotated[CurrentUser, Depends(_resident)]
