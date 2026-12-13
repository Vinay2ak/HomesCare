import hashlib
import json
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Header, Request
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert

from app.config import get_settings
from app.deps import AuthUser, Links, Resident, Session
from app.models import (
    Payment,
    PaymentKind,
    PaymentProvider,
    PaymentStatus,
    QuoteCheck,
    WebhookEvent,
)
from app.schemas import FeeChoice, PaymentOut, PlanOut, Prices, QuoteCheckDetail
from app.services import payments as service
from app.services.access import get_owned_home
from app.services.payment_links import is_signed_by_razorpay, read_link
from app.services.quotes import get_owned_quote
from homecare_shared.auth import CurrentUser
from homecare_shared.exceptions import AppError, ConflictError, NotFoundError

router = APIRouter(tags=["payments"])


@router.get("/payments/prices")
async def get_prices(user: AuthUser, links: Links) -> Prices:
    """What HomeCare charges. The technician's price is never part of it."""
    return Prices(
        check_paise=service.CHECK_FEE_PAISE,
        plan_paise=service.PLAN_FEE_PAISE,
        plan_checks=service.PLAN_CHECKS,
        is_open=links is not None,
        is_test=links is not None and links.provider is not PaymentProvider.RAZORPAY_LIVE,
    )


@router.get("/homes/{home_id}/plan")
async def get_home_plan(home_id: UUID, user: AuthUser, session: Session) -> PlanOut | None:
    await get_owned_home(session, home_id, user)
    found = await service.current_plan(session, home_id)
    return found and PlanOut(
        home_id=home_id,
        checks_total=found.plan.checks_total,
        checks_left=found.plan.checks_total - found.checks_used,
        ends_at=found.plan.ends_at,
    )


async def _open_payment(
    session: Session,
    links: Links,
    user: CurrentUser,
    kind: PaymentKind,
    home_id: UUID,
    quote: QuoteCheck | None = None,
) -> Payment:
    try:
        payment = await service.open_payment(
            session, links, user, kind, home_id=home_id, quote=quote
        )
    except ConflictError:
        # An earlier link may have turned out to be paid, and that has to be kept.
        await session.commit()
        raise
    await session.commit()
    return payment


@router.post("/homes/{home_id}/plan", response_model=PaymentOut)
async def buy_home_plan(
    home_id: UUID, user: Resident, session: Session, links: Links
) -> Payment:
    """Asking again gives the same payment link, so a plan is bought once."""
    await get_owned_home(session, home_id, user)
    return await _open_payment(session, links, user, PaymentKind.PLAN, home_id)


@router.post("/quote-checks/{quote_id}/fee", response_model=PaymentOut)
async def pay_quote_fee(
    quote_id: UUID, body: FeeChoice, user: Resident, session: Session, links: Links
) -> Payment:
    """A link for HomeCare's fee. PLAN buys a plan, which then covers this check too."""
    quote = await get_owned_quote(session, quote_id, user, lock=True)
    return await _open_payment(session, links, user, body.kind, quote.home_id, quote)


@router.post("/quote-checks/{quote_id}/use-plan", response_model=QuoteCheckDetail)
async def use_plan_for_quote(
    quote_id: UUID, user: Resident, session: Session, links: Links
) -> QuoteCheck:
    """Takes one of the checks left in the home's plan, instead of a payment."""
    quote = await get_owned_quote(session, quote_id, user, lock=True)
    await service.use_plan(session, links, quote, user)
    await session.commit()
    return await get_owned_quote(session, quote_id, user)


@router.get("/payments/{payment_id}", response_model=PaymentOut)
async def get_payment(payment_id: UUID, user: AuthUser, session: Session) -> Payment:
    return await service.get_own_payment(session, payment_id, user)


@router.post("/payments/{payment_id}/refresh", response_model=PaymentOut)
async def refresh_payment(
    payment_id: UUID, user: AuthUser, session: Session, links: Links
) -> Payment:
    """Asks Razorpay whether it was paid. For when the family comes back from the link."""
    payment = await service.get_own_payment(session, payment_id, user)
    payment = await service.refresh(session, links, payment)
    await session.commit()
    return payment


@router.post("/payments/{payment_id}/simulate", response_model=PaymentOut)
async def simulate_payment(
    payment_id: UUID, user: AuthUser, session: Session, links: Links
) -> Payment:
    """Only for development: the button on the pretend payment page."""
    payment = await service.get_own_payment(session, payment_id, user)
    is_simulated = links is not None and links.provider is PaymentProvider.SIMULATED
    if not is_simulated or payment.provider is not PaymentProvider.SIMULATED:
        raise NotFoundError("Payment not found")
    if payment.status is PaymentStatus.CLOSED:
        raise ConflictError("This payment link is closed", error_code="PAYMENT_CLOSED")
    payment = await service.settle(session, payment.id, f"sim_pay_{payment.id.hex}")
    await session.commit()
    return payment


@router.post("/payments/razorpay-webhook", include_in_schema=False)
async def razorpay_webhook(
    request: Request,
    session: Session,
    x_razorpay_signature: Annotated[str, Header()] = "",
    x_razorpay_event_id: Annotated[str | None, Header(max_length=64)] = None,
) -> dict[str, str]:
    """Razorpay's messages. Each is signed, and may come several times or out of order."""
    secret = get_settings().razorpay_webhook_secret
    if secret is None:
        raise NotFoundError("Route not found")
    body = await request.body()
    if not is_signed_by_razorpay(body, x_razorpay_signature, secret.get_secret_value()):
        raise AppError("Wrong signature", status_code=400, error_code="BAD_SIGNATURE")
    message = json.loads(body)
    event_type = str(message["event"])[:64]
    # In one transaction with its effect, so a message whose handling fails is handled again.
    is_new = await session.scalar(
        insert(WebhookEvent)
        .values(
            id=x_razorpay_event_id or hashlib.sha256(body).hexdigest(), event_type=event_type
        )
        .on_conflict_do_nothing()
        .returning(WebhookEvent.id)
    )
    if is_new and event_type == "payment_link.paid":
        entities = message["payload"]
        link = entities["payment_link"]["entity"]
        payment = await session.scalar(select(Payment).where(Payment.link_id == link["id"]))
        # The account may have links that were not made here.
        if payment and read_link(link).paid_with and link["amount_paid"] >= payment.amount_paise:
            await service.settle(session, payment.id, entities["payment"]["entity"]["id"])
    await session.commit()
    return {"status": "ok"}
