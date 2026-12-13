"""Who agreed to what. Nothing is stored about a person, or filmed in a home, without it."""

from uuid import UUID

from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Consent, ConsentKind, User
from app.schemas import ConsentText, UserOut
from homecare_shared.db import utcnow
from homecare_shared.exceptions import ConflictError, ForbiddenError

# The date of the notice in the web app's `lib/privacy-text.ts`. Change both together:
# everyone is then asked again.
NOTICE_VERSION = "2026-12-13"


def require_current(text: ConsentText) -> None:
    """What people agreed to must be the text that is in force."""
    if text.notice_version != NOTICE_VERSION:
        raise ConflictError(
            "The privacy notice has changed. Reload the page to see it.",
            error_code="NOTICE_CHANGED",
        )


async def current_consents(session: AsyncSession, user_id: UUID) -> set[ConsentKind]:
    kinds = await session.scalars(
        select(Consent.kind).where(
            Consent.user_id == user_id,
            Consent.notice_version == NOTICE_VERSION,
            Consent.withdrawn_at.is_(None),
        )
    )
    return set(kinds)


async def give_consent(
    session: AsyncSession, user_id: UUID, kind: ConsentKind, text: ConsentText
) -> None:
    """Safe to repeat."""
    require_current(text)
    await session.execute(
        insert(Consent)
        .values(
            kind=kind,
            user_id=user_id,
            notice_version=text.notice_version,
            language=text.language,
        )
        .on_conflict_do_nothing()
    )


async def take_back(session: AsyncSession, user_id: UUID, kind: ConsentKind) -> None:
    await session.execute(
        update(Consent)
        .where(
            Consent.user_id == user_id, Consent.kind == kind, Consent.withdrawn_at.is_(None)
        )
        .values(withdrawn_at=utcnow())
    )


async def require_home_media(session: AsyncSession, user_id: UUID) -> None:
    if ConsentKind.HOME_MEDIA not in await current_consents(session, user_id):
        raise ForbiddenError(
            "Allow photos and videos from the home first", error_code="HOME_MEDIA_NOT_ALLOWED"
        )


async def describe_user(session: AsyncSession, user: User) -> UserOut:
    consents = await current_consents(session, user.id)
    return UserOut(
        id=user.id,
        phone=user.phone or "",
        role=user.role,  # type: ignore[arg-type]  # only these roles are ever stored
        full_name=user.full_name,
        created_at=user.created_at,
        has_accepted_notice=ConsentKind.NOTICE in consents,
        allows_home_media=ConsentKind.HOME_MEDIA in consents,
    )
