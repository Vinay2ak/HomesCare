"""How a repair ended: the last steps of a quote check."""

from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    AssetHealth,
    QuoteCheck,
    QuoteEventType,
    QuoteLine,
    QuoteOutcome,
    QuoteStatus,
)
from app.services.completion import recalculate_health_score
from app.services.price_book import learn_final_prices
from app.services.quotes import log_event, require_status
from homecare_shared.db import utcnow


async def _first_total(session: AsyncSession, quote: QuoteCheck) -> int:
    """What the first quote for this repair asked, before any revision."""
    first_id, earlier_id = quote.id, quote.revision_of_id
    while earlier_id:
        first_id = earlier_id
        earlier_id = await session.scalar(
            select(QuoteCheck.revision_of_id).where(QuoteCheck.id == first_id)
        )
    total = await session.scalar(
        select(func.sum(QuoteLine.amount_paise)).where(QuoteLine.quote_check_id == first_id)
    )
    assert total is not None  # A verdict needs items, and a revision needs a verdict.
    return total


async def record_outcome(
    session: AsyncSession, quote: QuoteCheck, user_id: UUID, paid_paise: int, is_fixed: bool
) -> None:
    """The caller holds the quote's lock."""
    if quote.status is not QuoteStatus.OUTCOME_RECORDED:
        require_status(
            quote,
            QuoteStatus.PAID,
            "Say how it went once the Quote Check fee is settled, and until the fault is fixed",
        )
    now = utcnow()
    if quote.outcome is None:
        quote.outcome = QuoteOutcome(original_amount_paise=await _first_total(session, quote))
    quote.outcome.final_amount_paise = paid_paise
    quote.outcome.is_fixed = is_fixed
    quote.outcome.recorded_at = now
    quote.status = QuoteStatus.OUTCOME_RECORDED
    log_event(session, quote, QuoteEventType.OUTCOME_RECORDED, user_id)
    if not is_fixed:
        return
    quote.asset.last_serviced_at = now
    quote.asset.health_status = AssetHealth.HEALTHY
    await learn_final_prices(session, quote, paid_paise)
    await session.flush()
    await recalculate_health_score(session, quote.home_id)
    _close(session, quote, user_id)


def close_unfixed(session: AsyncSession, quote: QuoteCheck, user_id: UUID) -> None:
    require_status(quote, QuoteStatus.OUTCOME_RECORDED, "First say how the repair went")
    _close(session, quote, user_id)


def _close(session: AsyncSession, quote: QuoteCheck, user_id: UUID) -> None:
    quote.status = QuoteStatus.CLOSED
    log_event(session, quote, QuoteEventType.CLOSED, user_id)
