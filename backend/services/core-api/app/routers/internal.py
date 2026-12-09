"""Service-to-service routes. The gateway returns 404 for /internal/*."""

from datetime import timedelta
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.orm import aliased

from app.deps import Session
from app.models import Home, Job, User, Warranty, WarrantyStatus
from app.schemas import (
    Contact,
    ExpiringWarranty,
    InternalJobOut,
    JobNotificationContext,
    WarrantyOut,
    WorkerLinkLookup,
    WorkerLinkOut,
)
from app.services.proof import can_submit_proof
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
            .where(Job.id == job_id)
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
        worker=Contact.model_validate(technician) if technician else None,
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
