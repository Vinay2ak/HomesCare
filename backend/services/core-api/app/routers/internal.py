"""Service-to-service routes. The gateway returns 404 for /internal/*."""

from collections.abc import Sequence
from datetime import timedelta
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from sqlalchemy import delete, select, update
from sqlalchemy.orm import aliased, selectinload

from app.deps import Session
from app.models import (
    Erasure,
    Home,
    Job,
    QuoteCheck,
    QuoteFile,
    User,
    Warranty,
    WarrantyStatus,
)
from app.schemas import (
    Contact,
    ErasureOut,
    ExpiringWarranty,
    InternalJobOut,
    JobNotificationContext,
    QuoteFileRegister,
    QuoteNotificationContext,
    QuoteUploadLookup,
    QuoteUploadOut,
    WarrantyOut,
    WorkerLinkLookup,
    WorkerLinkOut,
)
from app.services.erasure import collect_old_media, open_erasures
from app.services.proof import can_submit_proof
from app.services.quotes import find_by_device, require_open_link, require_waiting
from homecare_shared.auth import verify_internal_service_key
from homecare_shared.db import utcnow
from homecare_shared.exceptions import NotFoundError

router = APIRouter(
    prefix="/internal",
    dependencies=[Depends(verify_internal_service_key)],
    include_in_schema=False,
)


@router.get("/jobs/{job_id}")
async def get_internal_job(job_id: UUID, session: Session) -> InternalJobOut:
    row = (
        await session.execute(
            select(
                Job.id, Job.home_id, Home.owner_id.label("homeowner_id"), Job.worker_id,
                Job.job_source, Job.status, Job.estimated_min_inr, Job.estimated_max_inr,
                Job.final_amount_inr,
            )
            .join(Home, Home.id == Job.home_id)
            .where(Job.id == job_id)
        )
    ).one_or_none()
    if row is None:
        raise NotFoundError("Job not found")
    return InternalJobOut.model_validate(row)


@router.get("/jobs/{job_id}/notification-context")
async def get_notification_context(job_id: UUID, session: Session) -> JobNotificationContext:
    """Who to notify about a job, and what to tell them."""
    owner, worker = aliased(User), aliased(User)
    row = (
        await session.execute(
            select(Job, Home, owner, worker, Warranty)
            .join(Home, Home.id == Job.home_id)
            .join(owner, owner.id == Home.owner_id)
            .outerjoin(worker, worker.id == Job.worker_id)
            .outerjoin(Warranty, Warranty.job_id == Job.id)
            .where(Job.id == job_id, owner.deleted_at.is_(None))
        )
    ).one_or_none()
    if row is None:
        raise NotFoundError("Job not found")
    job, home, homeowner, technician, warranty = row
    return JobNotificationContext(
        job_id=job.id,
        job_title=job.title,
        job_status=job.status,
        home_nickname=home.nickname,
        worker_magic_token=job.worker_magic_token,
        homeowner=Contact.model_validate(homeowner),
        worker=(
            Contact.model_validate(technician)
            if technician and technician.deleted_at is None
            else None
        ),
        warranty=WarrantyOut.model_validate(warranty) if warranty else None,
    )


@router.get("/warranties/expiring")
async def list_expiring_warranties(
    session: Session,
    within_days: Annotated[int, Query(ge=1, le=30)] = 7,
    limit: Annotated[int, Query(ge=1, le=500)] = 500,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> list[ExpiringWarranty]:
    now = utcnow()
    rows = await session.execute(
        select(Warranty, Job.title, Home.nickname, User)
        .join(Job, Job.id == Warranty.job_id)
        .join(Home, Home.id == Warranty.home_id)
        .join(User, User.id == Home.owner_id)
        .where(
            Warranty.status == WarrantyStatus.ACTIVE,
            Warranty.expires_at > now,
            Warranty.expires_at <= now + timedelta(days=within_days),
            User.deleted_at.is_(None),
        )
        .order_by(Warranty.expires_at, Warranty.id)
        .limit(limit)
        .offset(offset)
    )
    return [
        ExpiringWarranty(
            warranty_id=warranty.id,
            certificate_code=warranty.certificate_code,
            expires_at=warranty.expires_at,
            job_title=title,
            home_nickname=nickname,
            homeowner=Contact.model_validate(homeowner),
        )
        for warranty, title, nickname, homeowner in rows
    ]


@router.post("/worker-links/resolve")
async def resolve_worker_link(body: WorkerLinkLookup, session: Session) -> WorkerLinkOut:
    """Which job a magic link belongs to, so ai-media-service can accept its uploads."""
    job = await session.scalar(
        select(Job).where(Job.worker_magic_token == body.worker_magic_token)
    )
    if job is None:
        raise NotFoundError("This link is not valid")
    return WorkerLinkOut(job_id=job.id, can_submit_proof=can_submit_proof(job))


@router.post("/quote-uploads/resolve")
async def resolve_quote_upload(body: QuoteUploadLookup, session: Session) -> QuoteUploadOut:
    """Which quote check a phone may add files to."""
    quote = await find_by_device(session, body.device_key)
    require_open_link(quote)
    return QuoteUploadOut(quote_check_id=quote.id)


@router.get("/quote-checks/{quote_id}/notification-context")
async def get_quote_notification_context(
    quote_id: UUID, session: Session
) -> QuoteNotificationContext:
    row = (
        await session.execute(
            select(QuoteCheck, Home.nickname, User)
            .join(Home, Home.id == QuoteCheck.home_id)
            .join(User, User.id == Home.owner_id)
            .where(QuoteCheck.id == quote_id)
            .options(selectinload(QuoteCheck.asset), selectinload(QuoteCheck.verdict))
        )
    ).one_or_none()
    if row is None:
        raise NotFoundError("Quote check not found")
    quote, nickname, homeowner = row
    reviewers = await session.scalars(select(User).where(User.role == "reviewer", User.deleted_at.is_(None)))
    asset = quote.asset
    size = f"{asset.tonnage:g} ton" if asset.tonnage else None
    kind = f"{asset.ac_type.lower()} AC" if asset.ac_type else "AC"
    return QuoteNotificationContext(
        appliance=" ".join(filter(None, (asset.brand, size, kind))),
        home_nickname=nickname,
        status=quote.status,
        result=quote.result,
        homeowner=Contact.model_validate(homeowner),
        reviewers=[Contact.model_validate(reviewer) for reviewer in reviewers],
    )


async def _lock_waiting_quote(session: Session, quote_id: UUID) -> None:
    quote = await session.get(QuoteCheck, quote_id, with_for_update=True)
    if quote is None:
        raise NotFoundError("Quote check not found")
    require_waiting(quote)


@router.put("/quote-checks/{quote_id}/files", status_code=204)
async def register_quote_file(quote_id: UUID, body: QuoteFileRegister, session: Session) -> None:
    """Add a checked file, in place of any earlier one for the same purpose."""
    await _lock_waiting_quote(session, quote_id)
    await session.execute(
        delete(QuoteFile).where(
            QuoteFile.quote_check_id == quote_id, QuoteFile.purpose == body.purpose
        )
    )
    session.add(QuoteFile(quote_check_id=quote_id, **body.model_dump()))
    await session.commit()


@router.delete("/quote-checks/{quote_id}/files/{file_id}", status_code=204)
async def unregister_quote_file(quote_id: UUID, file_id: UUID, session: Session) -> None:
    await _lock_waiting_quote(session, quote_id)
    await session.execute(
        delete(QuoteFile).where(QuoteFile.quote_check_id == quote_id, QuoteFile.id == file_id)
    )
    await session.commit()


@router.post("/erasures/collect", response_model=list[ErasureOut])
async def collect_erasures(session: Session) -> Sequence[Erasure]:
    """What to delete now, including the files of checks that ended 180 days ago."""
    await collect_old_media(session)
    erasures = await open_erasures(session)
    await session.commit()
    return erasures


@router.post("/erasures/{erasure_id}/done", status_code=204)
async def finish_erasure(erasure_id: UUID, session: Session) -> None:
    await session.execute(
        update(Erasure)
        .where(Erasure.id == erasure_id, Erasure.done_at.is_(None))
        .values(done_at=utcnow())
    )
    await session.commit()
