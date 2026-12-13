from uuid import UUID

from fastapi import APIRouter, Request
from sqlalchemy import func, select
from sqlalchemy.orm import aliased, selectinload

from app.deps import AuthUser, Limit, Offset, Resident, Session
from app.models import (
    Asset,
    AssetCategory,
    Consent,
    ConsentKind,
    Home,
    QuoteCheck,
    QuoteEventType,
    QuoteFilePurpose,
    QuoteLine,
    QuoteStatus,
)
from app.schemas import (
    GuestQuote,
    Page,
    QuoteAppliance,
    QuoteCheckCreate,
    QuoteCheckDetail,
    QuoteCheckOut,
    QuoteDecision,
    QuoteLinkStart,
    QuoteOutcomeIn,
    QuoteSend,
    TokenPath,
)
from app.services.access import get_owned_home
from app.services.consents import require_current, require_home_media
from app.services.outcomes import close_unfixed, record_outcome
from app.services.price_book import remember_prices
from app.services.quote_news import announce
from app.services.quotes import (
    find_by_device,
    find_by_link,
    get_owned_quote,
    hash_device_key,
    log_event,
    owned_quotes,
    renew_link,
    require_open_link,
    require_status,
    require_waiting,
    start_check,
)
from app.services.review_hours import review_due_at
from homecare_shared.db import utcnow
from homecare_shared.exceptions import AppError, ConflictError, NotFoundError

router = APIRouter(tags=["quotes"])


@router.post("/quote-checks", status_code=201)
async def create_quote_check(
    body: QuoteCheckCreate, user: Resident, session: Session
) -> QuoteCheckDetail:
    """Also saves the AC's details on the appliance, because the fair price depends on them."""
    await get_owned_home(session, body.home_id, user)
    asset = await session.scalar(
        select(Asset).where(Asset.id == body.asset_id, Asset.home_id == body.home_id)
    )
    if asset is None:
        raise NotFoundError("Asset not found in this home")
    if asset.category is not AssetCategory.AC:
        raise AppError(
            "Only AC quotes can be checked for now", status_code=422, error_code="NOT_AN_AC"
        )
    for field in ("ac_type", "tonnage", "is_inverter", "purchase_year"):
        setattr(asset, field, getattr(body, field))
    quote = await start_check(session, home_id=body.home_id, asset_id=asset.id, user=user)
    await session.commit()
    return QuoteCheckDetail.model_validate(await get_owned_quote(session, quote.id, user))


@router.get("/quote-checks")
async def list_quote_checks(
    user: AuthUser,
    session: Session,
    home_id: UUID | None = None,
    limit: Limit = 20,
    offset: Offset = 0,
) -> Page[QuoteCheckOut]:
    """Newest first, without those that a new quote has replaced."""
    newer = aliased(QuoteCheck)
    query = owned_quotes(user).where(
        ~select(newer.id).where(newer.revision_of_id == QuoteCheck.id).exists()
    )
    if home_id:
        query = query.where(QuoteCheck.home_id == home_id)
    total = await session.scalar(select(func.count()).select_from(query.subquery()))
    quotes = await session.scalars(
        query.options(selectinload(QuoteCheck.asset), selectinload(QuoteCheck.verdict))
        .order_by(QuoteCheck.created_at.desc(), QuoteCheck.id)
        .limit(limit)
        .offset(offset)
    )
    return Page(
        items=[QuoteCheckOut.model_validate(quote) for quote in quotes],
        total=total or 0,
        limit=limit,
        offset=offset,
    )


@router.get("/quote-checks/{quote_id}", response_model=QuoteCheckDetail)
async def get_quote_check(quote_id: UUID, user: AuthUser, session: Session) -> QuoteCheck:
    return await get_owned_quote(session, quote_id, user)


@router.post("/quote-checks/{quote_id}/link", response_model=QuoteCheckDetail)
async def renew_quote_link(quote_id: UUID, user: AuthUser, session: Session) -> QuoteCheck:
    """The old link stops working. Files that were already added stay."""
    quote = await get_owned_quote(session, quote_id, user, lock=True)
    require_waiting(quote)
    await require_home_media(session, user.user_id)
    renew_link(quote)
    log_event(session, quote, QuoteEventType.LINK_RENEWED, user.user_id)
    await session.commit()
    return quote


DECISIONS = {
    "APPROVE": (QuoteStatus.APPROVED, QuoteEventType.APPROVED),
    "REVISE": (QuoteStatus.REVISION_REQUESTED, QuoteEventType.REVISION_REQUESTED),
    "REJECT": (QuoteStatus.REJECTED, QuoteEventType.REJECTED),
}


@router.post("/quote-checks/{quote_id}/decision", response_model=QuoteCheckDetail)
async def decide_on_quote(
    quote_id: UUID, body: QuoteDecision, user: AuthUser, session: Session
) -> QuoteCheck:
    """The family's answer to a verdict. REVISE also starts the check for the new quote.

    After APPROVE, the prices go to the price book, where an admin looks at them.
    """
    quote = await get_owned_quote(session, quote_id, user, lock=True)
    require_status(
        quote, QuoteStatus.VERDICT_READY, "This quote has no verdict, or you have answered it"
    )
    quote.status, event_type = DECISIONS[body.decision]
    quote.decided_at = utcnow()
    log_event(session, quote, event_type, user.user_id)
    if quote.status is QuoteStatus.APPROVED:
        home = await session.get_one(Home, quote.home_id)
        remember_prices(session, quote, home.city)
    if quote.status is QuoteStatus.REVISION_REQUESTED:
        await start_check(
            session,
            home_id=quote.home_id,
            asset_id=quote.asset_id,
            user=user,
            revision_of_id=quote.id,
        )
    await session.commit()
    return await get_owned_quote(session, quote_id, user)


@router.post("/quote-checks/{quote_id}/outcome", response_model=QuoteCheckDetail)
async def record_quote_outcome(
    quote_id: UUID, body: QuoteOutcomeIn, user: AuthUser, session: Session
) -> QuoteCheck:
    """How it went. A fixed fault closes the check; otherwise it can be told again later."""
    quote = await get_owned_quote(session, quote_id, user, lock=True)
    await record_outcome(session, quote, user.user_id, body.final_amount_paise, body.is_fixed)
    await session.commit()
    return await get_owned_quote(session, quote_id, user)


@router.post("/quote-checks/{quote_id}/close", response_model=QuoteCheckDetail)
async def close_quote_check(quote_id: UUID, user: AuthUser, session: Session) -> QuoteCheck:
    """For a fault that was never fixed."""
    quote = await get_owned_quote(session, quote_id, user, lock=True)
    close_unfixed(session, quote, user.user_id)
    await session.commit()
    return quote


# --- For the technician or parent, without a login ---------------------------


def _require_unclaimed(quote: QuoteCheck, device_key_hash: str | None = None) -> None:
    if quote.device_key_hash not in (None, device_key_hash):
        raise ConflictError("This link was opened on another phone", error_code="LINK_USED")


@router.get("/quote-link/{link_token}", response_model=QuoteAppliance)
async def get_quote_link(link_token: TokenPath, session: Session) -> Asset:
    """Looking does not claim the link: chat apps open links to make previews."""
    quote = await find_by_link(session, link_token)
    _require_unclaimed(quote)
    require_open_link(quote)
    return quote.asset


@router.post("/quote-link/{link_token}/start", response_model=GuestQuote)
async def start_quote_link(
    link_token: TokenPath, body: QuoteLinkStart, session: Session
) -> QuoteCheck:
    """Ties the link to one phone, whose key is then the only way in.

    The phone makes the key and saves it first, so repeating a call whose
    answer was lost is safe. The person who lives there agrees to photos and videos first.
    """
    require_current(body.consent)
    quote = await find_by_link(session, link_token, lock=True)
    device_key_hash = hash_device_key(body.device_key)
    _require_unclaimed(quote, device_key_hash)
    require_open_link(quote)
    if quote.device_key_hash is None:
        quote.device_key_hash = device_key_hash
        quote.opened_at = utcnow()
        session.add(
            Consent(
                kind=ConsentKind.HOME_MEDIA,
                quote_check_id=quote.id,
                notice_version=body.consent.notice_version,
                language=body.consent.language,
            )
        )
        log_event(session, quote, QuoteEventType.LINK_OPENED)
        await session.commit()
    return quote


@router.get("/quote-upload/{device_key}", response_model=GuestQuote)
async def get_guest_quote(device_key: TokenPath, session: Session) -> QuoteCheck:
    quote = await find_by_device(session, device_key)
    if quote.status is QuoteStatus.LINK_SENT:
        require_open_link(quote)
    return quote


@router.post("/quote-upload/{device_key}/send", response_model=GuestQuote)
async def send_quote(
    device_key: TokenPath, body: QuoteSend, request: Request, session: Session
) -> QuoteCheck:
    quote = await find_by_device(session, device_key, lock=True)
    require_open_link(quote)
    has_photo = any(file.purpose is QuoteFilePurpose.QUOTE_PHOTO for file in quote.files)
    if not (has_photo or body.lines):
        raise AppError(
            "Add a photo of the quote, or type its items",
            status_code=422,
            error_code="QUOTE_EMPTY",
        )
    quote.lines = [
        QuoteLine(position=position, **line.model_dump())
        for position, line in enumerate(body.lines)
    ]
    quote.technician_upi_id = body.upi_id
    quote.status = QuoteStatus.UPLOADED
    quote.sent_at = utcnow()
    quote.review_due_at = review_due_at(quote.sent_at)
    log_event(session, quote, QuoteEventType.QUOTE_SENT)
    await session.commit()
    await announce(request.app.state.redis, quote.id, "quote.sent")
    return quote
