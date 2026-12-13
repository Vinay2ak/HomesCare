"""Numbers that say whether Quote Check works: is it paid for, and does it change anything?"""

from datetime import date, datetime, time, timedelta

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    Payment,
    PaymentKind,
    PaymentStatus,
    PricePoint,
    PriceStatus,
    QuoteCheck,
    QuoteLine,
    QuoteOutcome,
    QuoteStatus,
    QuoteVerdict,
)
from app.schemas import DayCount, Metrics, PriceCount
from app.services.price_book import today_in_india
from app.services.review_hours import INDIA


async def _paid_per_day(session: AsyncSession, since: datetime, first_day: date) -> list[DayCount]:
    day = func.date(func.timezone("Asia/Kolkata", QuoteCheck.paid_at))
    rows = await session.execute(
        select(day, func.count()).where(QuoteCheck.paid_at >= since).group_by(day)
    )
    counts = {paid_on: count for paid_on, count in rows}
    length = (today_in_india() - first_day).days + 1
    days = (first_day + timedelta(days=passed) for passed in range(length))
    return [DayCount(day=day, count=counts.get(day, 0)) for day in days]


async def collect_metrics(session: AsyncSession, days: int) -> Metrics:
    """For the last `days` days in India, today included. The price book is counted whole."""
    first_day = today_in_india() - timedelta(days=days - 1)
    since = datetime.combine(first_day, time(), INDIA)

    paid_per_day = await _paid_per_day(session, since, first_day)
    by_plan = await session.scalar(
        select(func.count()).where(QuoteCheck.paid_at >= since, QuoteCheck.plan_id.is_not(None))
    )
    income_paise, plans_sold = (
        await session.execute(
            select(
                func.coalesce(func.sum(Payment.amount_paise), 0),
                func.count().filter(Payment.kind == PaymentKind.PLAN),
            ).where(Payment.status == PaymentStatus.PAID, Payment.paid_at >= since)
        )
    ).one()

    answers = {
        status: count
        for status, count in await session.execute(
            select(QuoteCheck.status, func.count())
            .where(QuoteCheck.decided_at >= since)
            .group_by(QuoteCheck.status)
        )
    }
    revised = answers.pop(QuoteStatus.REVISION_REQUESTED, 0)
    rejected = answers.pop(QuoteStatus.REJECTED, 0)

    # Only finished repairs: an unfinished one has no final price yet.
    saved = QuoteOutcome.original_amount_paise - QuoteOutcome.final_amount_paise
    finished, changed, saved_paise = (
        await session.execute(
            select(
                func.count(), func.count().filter(saved != 0), func.coalesce(func.sum(saved), 0)
            ).where(QuoteOutcome.is_fixed, QuoteOutcome.recorded_at >= since)
        )
    ).one()

    waited = func.extract("epoch", QuoteVerdict.created_at - QuoteCheck.sent_at) / 60
    verdicts, on_time, median_minutes = (
        await session.execute(
            select(
                func.count(),
                func.count().filter(QuoteVerdict.created_at <= QuoteCheck.review_due_at),
                func.percentile_cont(0.5).within_group(waited),
            )
            .select_from(QuoteVerdict)
            .join(QuoteCheck, QuoteCheck.id == QuoteVerdict.quote_check_id)
            .where(QuoteVerdict.created_at >= since)
        )
    ).one()

    suggested, agreed = (
        await session.execute(
            select(func.count(), func.count().filter(QuoteLine.verdict == QuoteLine.suggested))
            .join(QuoteVerdict, QuoteVerdict.quote_check_id == QuoteLine.quote_check_id)
            .where(QuoteLine.suggested.is_not(None), QuoteVerdict.created_at >= since)
        )
    ).one()

    prices = await session.execute(
        select(PricePoint.city, PricePoint.item, func.count())
        .where(PricePoint.status == PriceStatus.IN_USE)
        .group_by(PricePoint.city, PricePoint.item)
        .order_by(PricePoint.city, PricePoint.item)
    )
    return Metrics(
        since=first_day,
        paid_per_day=paid_per_day,
        paid_by_plan=by_plan or 0,
        plans_sold=plans_sold,
        income_paise=income_paise,
        approved=sum(answers.values()),
        revised=revised,
        rejected=rejected,
        finished=finished,
        changed=changed,
        saved_paise=saved_paise,
        verdicts=verdicts,
        verdicts_on_time=on_time,
        median_verdict_minutes=None if median_minutes is None else round(median_minutes),
        suggested_items=suggested,
        agreed_items=agreed,
        price_counts=[
            PriceCount(city=city, item=item, count=count) for city, item, count in prices
        ],
    )
