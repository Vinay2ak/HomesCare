"""The reviewers' queue: look at a quote's evidence and judge its prices."""

from uuid import UUID

from fastapi import APIRouter, Request
from sqlalchemy import func, select
from sqlalchemy.orm import selectinload

from app.deps import Limit, Offset, Reviewer, Session
from app.models import (
    Home,
    QuoteCheck,
    QuoteEventType,
    QuoteLine,
    QuoteStatus,
    QuoteVerdict,
    User,
    Verdict,
)
from app.schemas import (
    Judgement,
    Page,
    ReviewClaim,
    ReviewDetail,
    ReviewOut,
    VerdictIn,
)
from app.services.price_book import price_ranges
from app.services.quote_news import announce
from app.services.quote_rules import overall, require_fair_wording
from app.services.quotes import log_event, require_status
from app.services.reviews import OPEN, FoundReview, find_review, flags_for, note_suggestions
from homecare_shared.auth import CurrentUser
from homecare_shared.exceptions import AppError, ConflictError

router = APIRouter(prefix="/reviews", tags=["reviews"])


def _summary(found: FoundReview, user: CurrentUser) -> dict[str, object]:
    quote, city, reviewer_name = found
    return {
        "id": quote.id,
        "asset": quote.asset,
        "city": city,
        "status": quote.status,
        "result": quote.result,
        "sent_at": quote.sent_at,
        "review_due_at": quote.review_due_at,
        "reviewer_name": reviewer_name,
        "is_mine": quote.reviewer_id == user.user_id,
    }


async def _detail(session: Session, quote_id: UUID, user: CurrentUser) -> ReviewDetail:
    found = await find_review(session, quote_id)
    quote = found.quote
    flags = await flags_for(session, quote)
    return ReviewDetail.model_validate(
        _summary(found, user)
        | {
            "purchase_year": quote.asset.purchase_year,
            "lines": quote.lines,
            "files": quote.files,
            "flags": flags,
            "price_ranges": await price_ranges(session, found.city),
            "verdict": quote.verdict,
            "revision_of_id": quote.revision_of_id,
            "asked": quote.asked,
        }
    )


@router.get("")
async def list_reviews(
    user: Reviewer, session: Session, done: bool = False, limit: Limit = 20, offset: Offset = 0
) -> Page[ReviewOut]:
    """Open ones in the order they are due, finished ones newest first."""
    wanted = QuoteCheck.verdict.has() if done else QuoteCheck.status.in_(OPEN)
    total = await session.scalar(select(func.count()).select_from(QuoteCheck).where(wanted))
    rows = await session.execute(
        select(QuoteCheck, Home.city, User.full_name)
        .join(Home, Home.id == QuoteCheck.home_id)
        .outerjoin(User, User.id == QuoteCheck.reviewer_id)
        .where(wanted)
        .options(selectinload(QuoteCheck.asset), selectinload(QuoteCheck.verdict))
        .order_by(QuoteCheck.sent_at.desc() if done else QuoteCheck.review_due_at, QuoteCheck.id)
        .limit(limit)
        .offset(offset)
    )
    return Page(
        items=[ReviewOut.model_validate(_summary(FoundReview(*row), user)) for row in rows],
        total=total or 0,
        limit=limit,
        offset=offset,
    )


@router.get("/{quote_id}")
async def get_review(quote_id: UUID, user: Reviewer, session: Session) -> ReviewDetail:
    return await _detail(session, quote_id, user)


@router.post("/{quote_id}/claim")
async def claim_review(
    quote_id: UUID, body: ReviewClaim, user: Reviewer, session: Session
) -> ReviewDetail:
    """One reviewer at a time. Safe to repeat."""
    quote = (await find_review(session, quote_id, lock=True)).quote
    if quote.status is not QuoteStatus.IN_REVIEW:
        require_status(quote, QuoteStatus.UPLOADED, "This quote already has a verdict")
    if quote.reviewer_id != user.user_id:
        if quote.reviewer_id and not body.take_over:
            raise ConflictError(
                "Another reviewer has started on this quote", error_code="REVIEW_TAKEN"
            )
        quote.status = QuoteStatus.IN_REVIEW
        quote.reviewer_id = user.user_id
        log_event(session, quote, QuoteEventType.REVIEW_STARTED, user.user_id)
        await session.commit()
    return await _detail(session, quote_id, user)


def _judge(line: QuoteLine, judgement: Judgement) -> None:
    if judgement.fair_max_paise and line.amount_paise <= judgement.fair_max_paise:
        raise AppError(
            "An overpriced item must cost more than its fair range",
            status_code=422,
            error_code="FAIR_RANGE_TOO_HIGH",
        )
    for field in Judgement.model_fields:
        setattr(line, field, getattr(judgement, field))


@router.post("/{quote_id}/verdict")
async def give_verdict(
    quote_id: UUID, body: VerdictIn, user: Reviewer, request: Request, session: Session
) -> ReviewDetail:
    """Final: the family sees it at once."""
    found = await find_review(session, quote_id, lock=True)
    quote = found.quote
    require_status(quote, QuoteStatus.IN_REVIEW, "This quote is not being reviewed")
    if quote.reviewer_id != user.user_id:
        raise ConflictError("Another reviewer has taken over this quote", error_code="REVIEW_TAKEN")
    judged = {line.line_id: line for line in body.lines}
    if len(judged) != len(body.lines) or judged.keys() != {line.id for line in quote.lines}:
        raise AppError("Judge every item once", status_code=422, error_code="LINES_DO_NOT_MATCH")
    if not (body.lines or body.added_lines):
        raise AppError(
            "Add the items from the photo of the quote", status_code=422, error_code="NO_LINES"
        )
    result = overall([line.verdict for line in (*body.lines, *body.added_lines)])
    if result is not Verdict.FAIR and body.ask is None:
        raise AppError(
            "Say what the family should ask the technician",
            status_code=422,
            error_code="ASK_NEEDED",
        )
    require_fair_wording(
        body.reason, body.ask, *(line.reason for line in (*body.lines, *body.added_lines))
    )

    for line in quote.lines:
        _judge(line, judged[line.id])
    for position, added in enumerate(body.added_lines, start=len(quote.lines)):
        line = QuoteLine(
            position=position,
            item=added.item,
            description=added.description,
            amount_paise=added.amount_paise,
            added_by_reviewer=True,
        )
        _judge(line, added)
        quote.lines.append(line)
    flags = await flags_for(session, quote)
    ranges = await price_ranges(session, found.city)
    quote.verdict = QuoteVerdict(
        verdict=result,
        reason=body.reason,
        ask=body.ask,
        note=body.note,
        source=note_suggestions(quote.lines, flags, ranges),
        reviewer_id=user.user_id,
    )
    quote.status = QuoteStatus.VERDICT_READY
    log_event(session, quote, QuoteEventType.VERDICT_GIVEN, user.user_id)
    await session.commit()
    await announce(request.app.state.redis, quote.id, "quote.verdict_ready")
    return await _detail(session, quote_id, user)
