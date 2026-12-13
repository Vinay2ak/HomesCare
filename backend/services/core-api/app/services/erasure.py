"""Deleting personal data: a whole account, or only the photos and videos from homes.

What is here goes at once. Files and messages are in ai-media-service, which asks
every hour what it has to delete (`Erasure`). Amounts, dates and the verdicts stay,
because accounts need them, but nothing says whose they were.
"""

from collections.abc import Collection, Sequence
from datetime import timedelta
from uuid import UUID

from sqlalchemy import Select, delete, exists, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    Asset,
    AuditAction,
    AuditEvent,
    Consent,
    ConsentKind,
    Erasure,
    Home,
    Job,
    JobProof,
    JobStatus,
    Payment,
    PaymentStatus,
    QuoteCheck,
    QuoteEvent,
    QuoteFile,
    QuoteLine,
    QuoteStatus,
    QuoteVerdict,
    Room,
    User,
    WorkerProfile,
)
from app.services.consents import take_back
from app.services.payment_links import PaymentLinks
from app.services.payments import close_payments
from app.tokens import new_passport_slug, new_secret_token
from homecare_shared.db import utcnow
from homecare_shared.exceptions import ConflictError

KEEP_MEDIA = timedelta(days=180)

# Somebody is working, or waits for money or an answer.
UNDER_WAY = (
    JobStatus.ASSIGNED,
    JobStatus.IN_PROGRESS,
    JobStatus.PROOF_SUBMITTED,
    JobStatus.APPROVED,
    JobStatus.DISPUTED,
)
# The family has not answered a verdict, so nothing else refers to these checks.
UNDECIDED = (
    QuoteStatus.LINK_SENT,
    QuoteStatus.UPLOADED,
    QuoteStatus.IN_REVIEW,
    QuoteStatus.VERDICT_READY,
)


def _homes_of(user_id: UUID) -> Select[tuple[UUID]]:
    return select(Home.id).where(Home.owner_id == user_id)


async def _drop_files(session: AsyncSession, quote_ids: Collection[UUID]) -> None:
    """From now on nobody can open them, even before they are deleted from storage."""
    await session.execute(delete(QuoteFile).where(QuoteFile.quote_check_id.in_(quote_ids)))


# --- Photos and videos ----------------------------------------------------------


async def withdraw_home_media(session: AsyncSession, user_id: UUID) -> None:
    """The consent, and every file that was taken because of it. The caller commits."""
    await take_back(session, user_id, ConsentKind.HOME_MEDIA)
    quotes = list(
        await session.scalars(
            select(QuoteCheck).where(QuoteCheck.home_id.in_(_homes_of(user_id))).with_for_update()
        )
    )
    for quote in quotes:
        if quote.status is QuoteStatus.LINK_SENT:
            quote.link_expires_at = utcnow()
            quote.device_key_hash = None
    if quotes:
        await _drop_files(session, [quote.id for quote in quotes])
        session.add(Erasure(quote_check_ids=[str(quote.id) for quote in quotes]))
    session.add(AuditEvent(action=AuditAction.HOME_MEDIA_WITHDRAWN, user_id=user_id))


async def collect_old_media(session: AsyncSession) -> None:
    """Checks on which nothing happened for 180 days. Closing one is the last thing to happen."""
    last_event = (
        select(func.max(QuoteEvent.occurred_at))
        .where(QuoteEvent.quote_check_id == QuoteCheck.id)
        .scalar_subquery()
    )
    old = list(
        await session.scalars(
            select(QuoteCheck.id)
            .where(
                exists().where(QuoteFile.quote_check_id == QuoteCheck.id),
                last_event < utcnow() - KEEP_MEDIA,
            )
            .limit(200)
            .with_for_update(of=QuoteCheck, skip_locked=True)
        )
    )
    if old:
        await _drop_files(session, old)
        session.add(Erasure(quote_check_ids=[str(quote_id) for quote_id in old]))


async def open_erasures(session: AsyncSession) -> Sequence[Erasure]:
    found = await session.scalars(
        select(Erasure).where(Erasure.done_at.is_(None)).order_by(Erasure.asked_at).limit(50)
    )
    return found.all()


# --- A whole account ------------------------------------------------------------


async def _require_nothing_open(session: AsyncSession, user: User) -> None:
    if user.is_staff:
        raise ConflictError(
            "Ask HomeCare to close a staff account, so that no quote is left waiting",
            error_code="STAFF_ACCOUNT",
        )
    under_way = await session.scalar(
        select(func.count())
        .select_from(Job)
        .where(
            Job.home_id.in_(_homes_of(user.id)) | (Job.worker_id == user.id),
            Job.status.in_(UNDER_WAY),
        )
    )
    if under_way:
        raise ConflictError(
            "A repair is still under way. Finish or cancel it, and then delete your account.",
            error_code="REPAIR_UNDER_WAY",
        )


async def _erase_quotes(session: AsyncSession, quotes: Sequence[QuoteCheck]) -> None:
    undecided = [quote.id for quote in quotes if quote.status in UNDECIDED]
    await _drop_files(session, [quote.id for quote in quotes])
    for table in (QuoteEvent, QuoteLine, QuoteVerdict, Consent):
        await session.execute(delete(table).where(table.quote_check_id.in_(undecided)))
    await session.execute(delete(QuoteCheck).where(QuoteCheck.id.in_(undecided)))
    for quote in quotes:
        if quote.id not in undecided:
            quote.technician_upi_id = quote.device_key_hash = None
            quote.link_token = new_secret_token()  # Not signed, so it opens nothing.


async def _erase_jobs(session: AsyncSession, job_ids: Sequence[UUID]) -> None:
    await session.execute(
        update(Job)
        .where(Job.id.in_(job_ids))
        .values(title="Repair", description="", ai_diagnosis_id=None)
    )
    await session.execute(
        update(Job)
        .where(Job.id.in_(job_ids), Job.status == JobStatus.OPEN)
        .values(status=JobStatus.CANCELLED)
    )
    await session.execute(
        update(JobProof)
        .where(JobProof.job_id.in_(job_ids))
        .values(
            external_worker_name=None,
            external_worker_phone=None,
            before_photo_keys=[],
            part_photo_keys=[],
            after_photo_keys=[],
            invoice_photo_key=None,
            notes=None,
        )
    )


async def _erase_homes(session: AsyncSession, homes: Sequence[Home]) -> None:
    for home in homes:
        home.nickname = "Deleted home"
        home.address_line = ""
        home.society_name = home.flat_number = None
        home.public_passport_slug = new_passport_slug()
    home_ids = [home.id for home in homes]
    await session.execute(
        update(Room).where(Room.home_id.in_(home_ids)).values(name="Room", floor=None)
    )
    for asset in await session.scalars(select(Asset).where(Asset.home_id.in_(home_ids))):
        asset.serial_number = None
        asset.qr_code_token = new_secret_token()


async def delete_account(session: AsyncSession, links: PaymentLinks | None, user: User) -> None:
    """The caller commits."""
    await _require_nothing_open(session, user)
    # In the order in which payments lock them too: quotes, homes, payments.
    quotes = (
        await session.scalars(
            select(QuoteCheck).where(QuoteCheck.home_id.in_(_homes_of(user.id))).with_for_update()
        )
    ).all()
    homes = (
        await session.scalars(select(Home).where(Home.owner_id == user.id).with_for_update())
    ).all()
    job_ids = (
        await session.scalars(select(Job.id).where(Job.home_id.in_(_homes_of(user.id))))
    ).all()
    pending = select(Payment).where(
        Payment.user_id == user.id, Payment.status == PaymentStatus.PENDING
    )
    await close_payments(session, links, (await session.scalars(pending.with_for_update())).all())

    session.add(
        Erasure(
            user_id=user.id,
            job_ids=[str(job_id) for job_id in job_ids],
            quote_check_ids=[str(quote.id) for quote in quotes],
        )
    )
    await _erase_quotes(session, quotes)
    await _erase_jobs(session, job_ids)
    await _erase_homes(session, homes)
    if profile := await session.get(WorkerProfile, user.id):
        profile.is_verified = False  # Off the list of technicians.
    user.phone = user.phone_hash = user.full_name = None
    user.deleted_at = utcnow()
    session.add(AuditEvent(action=AuditAction.ACCOUNT_DELETED, user_id=user.id))
