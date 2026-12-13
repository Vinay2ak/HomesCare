from collections.abc import AsyncIterator
from typing import Annotated

from fastapi import Depends, Query, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import ConsentKind, User
from app.services.consents import current_consents
from app.services.payment_links import PaymentLinks
from homecare_shared.auth import CurrentUser, get_current_user, require_roles
from homecare_shared.exceptions import ForbiddenError, UnauthorizedError


async def get_session(request: Request) -> AsyncIterator[AsyncSession]:
    """Handlers commit explicitly; anything uncommitted is rolled back."""
    async with AsyncSession(request.app.state.engine, expire_on_commit=False) as session:
        yield session


async def get_payment_links(request: Request) -> PaymentLinks | None:
    return request.app.state.payment_links


Session = Annotated[AsyncSession, Depends(get_session)]
# None when HomeCare can't take payments.
Links = Annotated[PaymentLinks | None, Depends(get_payment_links)]
AuthUser = Annotated[CurrentUser, Depends(get_current_user)]
Limit = Annotated[int, Query(ge=1, le=100)]
Offset = Annotated[int, Query(ge=0, le=1_000_000)]


async def _resident(
    user: Annotated[CurrentUser, Depends(require_roles("homeowner", "tenant"))],
    session: Session,
) -> CurrentUser:
    """May add records of their own. A valid token can outlive its account."""
    record = await session.get(User, user.user_id)
    if record is None or record.deleted_at:
        raise UnauthorizedError("This user no longer exists", error_code="USER_NOT_FOUND")
    if ConsentKind.NOTICE not in await current_consents(session, user.user_id):
        raise ForbiddenError(
            "Read and accept the privacy notice first", error_code="NOTICE_NOT_ACCEPTED"
        )
    return user


async def _require_same_role(user: CurrentUser, session: AsyncSession) -> CurrentUser:
    """Reads the role again, so that someone who was removed is out at once."""
    record = await session.get(User, user.user_id)
    if record is None or record.deleted_at or record.role != user.role:
        raise UnauthorizedError("This account can no longer do this", error_code="USER_NOT_FOUND")
    return user


async def _reviewer(
    user: Annotated[CurrentUser, Depends(require_roles("reviewer", "admin"))], session: Session
) -> CurrentUser:
    return await _require_same_role(user, session)


async def _admin(
    user: Annotated[CurrentUser, Depends(require_roles("admin"))], session: Session
) -> CurrentUser:
    return await _require_same_role(user, session)


Resident = Annotated[CurrentUser, Depends(_resident)]
Reviewer = Annotated[CurrentUser, Depends(_reviewer)]
Admin = Annotated[CurrentUser, Depends(_admin)]
