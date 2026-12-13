"""What a reviewer is shown about a quote, beyond the quote itself."""

from collections.abc import Collection
from typing import NamedTuple
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    AGREED,
    Home,
    QuoteCheck,
    QuoteFile,
    QuoteFilePurpose,
    QuoteLine,
    QuoteStatus,
    User,
    VerdictSource,
)
from app.services.price_book import PriceRange
from app.services.quote_rules import GAS_REFILLS, RECENT_GAS, ReviewFlag, find_flags, suggest
from app.services.quotes import DETAILS
from homecare_shared.exceptions import NotFoundError

OPEN = (QuoteStatus.UPLOADED, QuoteStatus.IN_REVIEW)


class FoundReview(NamedTuple):
    quote: QuoteCheck
    city: str
    reviewer_name: str | None


async def find_review(
    session: AsyncSession, quote_id: UUID, *, lock: bool = False
) -> FoundReview:
    """A quote that was not sent yet is reported as missing."""
    query = (
        select(QuoteCheck, Home.city, User.full_name)
        .join(Home, Home.id == QuoteCheck.home_id)
        .outerjoin(User, User.id == QuoteCheck.reviewer_id)
        .where(QuoteCheck.id == quote_id, QuoteCheck.status != QuoteStatus.LINK_SENT)
        .options(*DETAILS)
        .execution_options(populate_existing=True)
    )
    if lock:
        query = query.with_for_update(of=QuoteCheck)
    row = (await session.execute(query)).one_or_none()
    if row is None:
        raise NotFoundError("Quote not found")
    return FoundReview(*row)


async def flags_for(session: AsyncSession, quote: QuoteCheck) -> list[ReviewFlag]:
    assert quote.sent_at is not None
    had_gas_recently = await session.scalar(
        select(
            select(QuoteLine.id)
            .join(QuoteCheck, QuoteCheck.id == QuoteLine.quote_check_id)
            .where(
                QuoteCheck.asset_id == quote.asset_id,
                # Agreed to is the closest we know to "it was done".
                QuoteCheck.status.in_(AGREED),
                QuoteCheck.sent_at < quote.sent_at,
                QuoteCheck.sent_at > quote.sent_at - RECENT_GAS,
                QuoteLine.item.in_(GAS_REFILLS),
            )
            .exists()
        )
    )
    # When this replaces an earlier quote, that one's photo of the gauge still counts.
    has_gauge_photo = await session.scalar(
        select(
            select(QuoteFile.id)
            .where(
                QuoteFile.quote_check_id.in_([quote.id, quote.revision_of_id or quote.id]),
                QuoteFile.purpose == QuoteFilePurpose.GAUGE_PHOTO,
            )
            .exists()
        )
    )
    return find_flags(
        {line.item for line in quote.lines},
        has_gauge_photo=bool(has_gauge_photo),
        had_gas_recently=bool(had_gas_recently),
    )


def note_suggestions(
    lines: Collection[QuoteLine], flags: Collection[ReviewFlag], ranges: Collection[PriceRange]
) -> VerdictSource:
    """Keeps what was suggested beside each verdict, and says who decided."""
    usual = {found.item: found for found in ranges}
    for line in lines:
        line.suggested = suggest(line.item, line.amount_paise, flags, usual.get(line.item))
    agreed = [line.verdict is line.suggested for line in lines if line.suggested]
    return VerdictSource.BOTH if agreed and all(agreed) else VerdictSource.REVIEWER
