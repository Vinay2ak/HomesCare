"""HomeCare's fee for an approved quote: paid for one check, or covered by a yearly plan.

Rows are always locked in the order quote, home, payment, plan, so that a family's click
and a message from the payment provider can't block each other.
"""

import logging
from collections.abc import Sequence
from datetime import timedelta
from typing import NamedTuple
from uuid import UUID, uuid4

from sqlalchemy import and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    Home,
    HomePlan,
    Payment,
    PaymentKind,
    PaymentStatus,
    QuoteCheck,
    QuoteEventType,
    QuoteStatus,
)
from app.services.payment_links import PaymentLinks
from app.services.quotes import log_event, require_status
from homecare_shared.auth import CurrentUser
from homecare_shared.db import utcnow
from homecare_shared.exceptions import AppError, ConflictError, NotFoundError

CHECK_FEE_PAISE = 149_00
PLAN_FEE_PAISE = 499_00
PLAN_CHECKS = 6
PLAN_LIFETIME = timedelta(days=365)

LINK_LIFETIME = timedelta(hours=24)
# A link that ends sooner is replaced, so that nobody is cut off while paying.
TIME_TO_PAY = timedelta(minutes=10)

FEES = {
    PaymentKind.CHECK: (CHECK_FEE_PAISE, "HomeCare Quote Check, for one quote"),
    PaymentKind.PLAN: (PLAN_FEE_PAISE, "HomeCare Parent Home Plan, 6 Quote Checks in one year"),
}

logger = logging.getLogger(__name__)


class PlanUse(NamedTuple):
    plan: HomePlan
    checks_used: int


# --- Plans ----------------------------------------------------------------------


async def current_plan(
    session: AsyncSession, home_id: UUID, *, lock: bool = False
) -> PlanUse | None:
    """The home's plan that still has checks left, or else its latest one that has not ended."""
    query = (
        select(HomePlan)
        .where(HomePlan.home_id == home_id, HomePlan.ends_at > utcnow())
        .order_by(HomePlan.ends_at, HomePlan.id)
    )
    plans = list(await session.scalars(query.with_for_update() if lock else query))
    # Counted after locking, so two checks can't both take the last one.
    counts = await session.execute(
        select(QuoteCheck.plan_id, func.count())
        .where(QuoteCheck.plan_id.in_([plan.id for plan in plans]))
        .group_by(QuoteCheck.plan_id)
    )
    used = {plan_id: count for plan_id, count in counts}
    found = [PlanUse(plan, used.get(plan.id, 0)) for plan in plans]
    with_checks = [use for use in found if use.checks_used < use.plan.checks_total]
    return next(iter(with_checks or found[-1:]), None)


def has_checks(use: PlanUse | None) -> bool:
    return use is not None and use.checks_used < use.plan.checks_total


def _settle_quote(
    session: AsyncSession, quote: QuoteCheck, user_id: UUID, plan_id: UUID | None = None
) -> None:
    quote.status = QuoteStatus.PAID
    quote.paid_at = utcnow()
    quote.plan_id = plan_id
    log_event(session, quote, QuoteEventType.PAID, user_id)


async def use_plan(
    session: AsyncSession, links: PaymentLinks | None, quote: QuoteCheck, user: CurrentUser
) -> None:
    """The caller holds the quote's lock."""
    _require_approved(quote)
    await close_payments(session, links, await _open_payments(session, quote.home_id, quote.id))
    if quote.status is not QuoteStatus.APPROVED:
        return  # A link for it had been paid already.
    use = await current_plan(session, quote.home_id, lock=True)
    if use is None or not has_checks(use):
        raise ConflictError("This home has no plan with checks left", error_code="NO_PLAN")
    _settle_quote(session, quote, user.user_id, use.plan.id)


# --- Payment links --------------------------------------------------------------


def _require_approved(quote: QuoteCheck) -> None:
    require_status(
        quote, QuoteStatus.APPROVED, "The fee is due once, after you approve the quote"
    )


async def _open_payments(
    session: AsyncSession, home_id: UUID, quote_id: UUID | None, *, for_plan: bool = False
) -> Sequence[Payment]:
    """Links that could pay for the same thing. Locks the home, and then the payments."""
    await session.execute(
        select(Home.id).where(Home.id == home_id).with_for_update(key_share=True)
    )
    wanted = Payment.quote_check_id == quote_id
    if for_plan:
        is_plan = and_(Payment.home_id == home_id, Payment.kind == PaymentKind.PLAN)
        wanted = or_(wanted, is_plan) if quote_id else is_plan
    payments = await session.scalars(
        select(Payment)
        .where(Payment.status == PaymentStatus.PENDING, wanted)
        .order_by(Payment.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    return payments.all()


async def close_payments(
    session: AsyncSession, links: PaymentLinks | None, payments: Sequence[Payment]
) -> bool:
    """So that nobody pays twice. False if one had been paid already, which is then settled."""
    all_closed = True
    for payment in payments:
        if links and links.provider is payment.provider:
            state = await links.cancel(payment.link_id)
            if state.paid_with:
                await settle(session, payment.id, state.paid_with)
                all_closed = False
                continue
        payment.status = PaymentStatus.CLOSED
    await session.flush()
    return all_closed


async def open_payment(
    session: AsyncSession,
    links: PaymentLinks | None,
    user: CurrentUser,
    kind: PaymentKind,
    *,
    home_id: UUID,
    quote: QuoteCheck | None = None,
) -> Payment:
    """The link to pay on. Asking again gives the same one, for as long as it works.

    The caller has checked who owns the home, and holds the quote's lock.
    """
    if links is None:
        raise AppError(
            "HomeCare can't take payments yet", status_code=503, error_code="PAYMENTS_CLOSED"
        )
    if quote:
        _require_approved(quote)
    quote_id = quote.id if quote else None
    is_plan = kind is PaymentKind.PLAN
    opened = await _open_payments(session, home_id, quote_id, for_plan=is_plan)
    if is_plan and has_checks(await current_plan(session, home_id)):
        raise ConflictError("This home already has a plan", error_code="PLAN_ACTIVE")

    for payment in opened:
        if (
            (payment.kind, payment.quote_check_id) == (kind, quote_id)
            and payment.provider is links.provider
            and payment.expires_at > utcnow() + TIME_TO_PAY
        ):
            state = await links.look_up(payment.link_id)
            if state.paid_with:
                return await settle(session, payment.id, state.paid_with)
            if state.is_open:
                return payment
    if not await close_payments(session, links, opened):
        raise ConflictError(
            "Your earlier payment has just arrived. Nothing more is due now.",
            error_code="ALREADY_PAID",
        )

    amount_paise, description = FEES[kind]
    payment_id, expires_at = uuid4(), utcnow() + LINK_LIFETIME
    link = await links.create(payment_id, amount_paise, description, expires_at)
    payment = Payment(
        id=payment_id,
        kind=kind,
        user_id=user.user_id,
        home_id=home_id,
        quote_check_id=quote_id,
        amount_paise=amount_paise,
        provider=links.provider,
        link_id=link.id,
        link_url=link.url,
        expires_at=expires_at,
    )
    session.add(payment)
    await session.flush()
    return payment


async def get_own_payment(session: AsyncSession, payment_id: UUID, user: CurrentUser) -> Payment:
    payment = await session.get(Payment, payment_id)
    if payment is None or payment.user_id != user.user_id:
        raise NotFoundError("Payment not found")
    return payment


async def settle(session: AsyncSession, payment_id: UUID, provider_payment_id: str) -> Payment:
    """The money has arrived. Safe to repeat: webhooks come more than once, and so do clicks.

    Also after the link was closed here, because money that was paid always counts.
    """
    quote_id = await session.scalar(
        select(Payment.quote_check_id).where(Payment.id == payment_id)
    )
    quote = quote_id and await session.get(
        QuoteCheck, quote_id, with_for_update=True, populate_existing=True
    )
    payment = await session.get_one(
        Payment, payment_id, with_for_update=True, populate_existing=True
    )
    if payment.status is PaymentStatus.PAID:
        return payment
    payment.status = PaymentStatus.PAID
    payment.paid_at = now = utcnow()
    payment.provider_payment_id = provider_payment_id
    if payment.kind is PaymentKind.PLAN:
        plan = HomePlan(
            id=uuid4(),
            home_id=payment.home_id,
            checks_total=PLAN_CHECKS,
            starts_at=now,
            ends_at=now + PLAN_LIFETIME,
        )
        session.add(plan)
        await session.flush()
        payment.plan_id = plan.id
    if quote and quote.status is QuoteStatus.APPROVED:
        _settle_quote(session, quote, payment.user_id, payment.plan_id)
    elif payment.kind is PaymentKind.CHECK:
        # The links are closed before anything else pays the fee, so this should never be seen.
        logger.error("fee paid twice, refund it", extra={"payment_id": str(payment.id)})
    await session.flush()
    return payment


async def refresh(
    session: AsyncSession, links: PaymentLinks | None, payment: Payment
) -> Payment:
    """Asks the provider, for when its message is late or can't reach this computer."""
    if payment.status is PaymentStatus.PAID or links is None:
        return payment
    if links.provider is not payment.provider:
        return payment
    state = await links.look_up(payment.link_id)
    if state.paid_with:
        return await settle(session, payment.id, state.paid_with)
    return payment
