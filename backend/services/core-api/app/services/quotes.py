"""Finding quote checks, and their steps from link to decision.

A link works on one phone, for 48 hours, until the quote is sent. Every step is
taken under the check's row lock and leaves an event.
"""

import hashlib
from datetime import timedelta
from uuid import UUID, uuid4

from sqlalchemy import Select, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models import Home, QuoteCheck, QuoteEvent, QuoteEventType, QuoteStatus
from app.services.consents import require_home_media
from app.services.guest_links import is_genuine, new_link_token
from homecare_shared.auth import CurrentUser
from homecare_shared.db import utcnow
from homecare_shared.exceptions import AppError, ConflictError, NotFoundError

LINK_LIFETIME = timedelta(hours=48)

DETAILS = (
    selectinload(QuoteCheck.asset),
    selectinload(QuoteCheck.lines),
    selectinload(QuoteCheck.files),
    selectinload(QuoteCheck.verdict),
    selectinload(QuoteCheck.outcome),
    selectinload(QuoteCheck.next_version),
    selectinload(QuoteCheck.previous).selectinload(QuoteCheck.verdict),
)


def hash_device_key(device_key: str) -> str:
    return hashlib.sha256(device_key.encode()).hexdigest()


def owned_quotes(user: CurrentUser) -> Select[tuple[QuoteCheck]]:
    return (
        select(QuoteCheck)
        .join(Home, Home.id == QuoteCheck.home_id)
        .where(Home.owner_id == user.user_id)
    )


async def get_owned_quote(
    session: AsyncSession, quote_id: UUID, user: CurrentUser, *, lock: bool = False
) -> QuoteCheck:
    query = owned_quotes(user).where(QuoteCheck.id == quote_id).options(*DETAILS)
    if lock:
        query = query.with_for_update(of=QuoteCheck)
    quote = await session.scalar(query.execution_options(populate_existing=True))
    if quote is None:
        raise NotFoundError("Quote check not found")
    return quote


async def find_by_link(
    session: AsyncSession, link_token: str, *, lock: bool = False
) -> QuoteCheck:
    quote = None
    if is_genuine(link_token):
        query = select(QuoteCheck).where(QuoteCheck.link_token == link_token).options(*DETAILS)
        quote = await session.scalar(query.with_for_update(of=QuoteCheck) if lock else query)
    if quote is None:
        raise NotFoundError("This link is not valid")
    return quote


async def find_by_device(
    session: AsyncSession, device_key: str, *, lock: bool = False
) -> QuoteCheck:
    query = (
        select(QuoteCheck)
        .where(QuoteCheck.device_key_hash == hash_device_key(device_key))
        .options(*DETAILS)
    )
    quote = await session.scalar(query.with_for_update(of=QuoteCheck) if lock else query)
    if quote is None:
        raise NotFoundError("This link is not valid")
    return quote


def require_status(quote: QuoteCheck, status: QuoteStatus, message: str) -> None:
    if quote.status is not status:
        raise ConflictError(
            message, error_code="INVALID_QUOTE_STATUS", details={"status": quote.status}
        )


def require_waiting(quote: QuoteCheck) -> None:
    """Every change before the quote is sent goes through here."""
    require_status(quote, QuoteStatus.LINK_SENT, "This quote has already been sent")


def require_open_link(quote: QuoteCheck) -> None:
    require_waiting(quote)
    if quote.link_expires_at <= utcnow():
        raise AppError("This link has expired", status_code=410, error_code="LINK_EXPIRED")


def log_event(
    session: AsyncSession, quote: QuoteCheck, event_type: QuoteEventType, user_id: UUID | None = None
) -> None:
    session.add(QuoteEvent(quote_check_id=quote.id, event_type=event_type, user_id=user_id))


def renew_link(quote: QuoteCheck) -> None:
    """The old link stops working."""
    quote.link_expires_at = utcnow() + LINK_LIFETIME
    quote.link_token = new_link_token(quote.id, quote.link_expires_at)
    quote.device_key_hash = quote.opened_at = None


async def start_check(
    session: AsyncSession,
    *,
    home_id: UUID,
    asset_id: UUID,
    user: CurrentUser,
    revision_of_id: UUID | None = None,
) -> QuoteCheck:
    await require_home_media(session, user.user_id)
    quote = QuoteCheck(
        id=uuid4(),
        home_id=home_id,
        asset_id=asset_id,
        created_by_id=user.user_id,
        revision_of_id=revision_of_id,
    )
    renew_link(quote)
    session.add(quote)
    await session.flush()
    log_event(session, quote, QuoteEventType.CREATED, user.user_id)
    return quote
