from uuid import UUID, uuid4

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.deps import (
    IdempotencyKey,
    Session,
    UserActor,
    UserOrServiceActor,
    commit_and_respond,
)
from app.models import Dispute, EscrowAccount, EscrowStatus, LedgerEntry
from app.schemas import (
    DisputeCreate,
    DisputeOut,
    EscrowCreate,
    EscrowDetail,
    EscrowOut,
    LedgerEntryOut,
)
from app.services import escrow as service
from app.services.core_client import CoreJob, fetch_job
from app.services.escrow import Actor, IdempotentRequest, Result
from homecare_shared.exceptions import AppError, ConflictError, ForbiddenError, NotFoundError

router = APIRouter(prefix="/escrow", tags=["escrow"])

FUNDABLE_JOB_STATUSES = {"ASSIGNED", "IN_PROGRESS", "PROOF_SUBMITTED"}
PROOF_JOB_STATUSES = {"PROOF_SUBMITTED", "APPROVED"}


def _require_party(escrow: EscrowAccount, actor: Actor) -> None:
    """Outsiders get 404, so escrow IDs cannot be probed."""
    if actor.id is None or actor.id not in (escrow.payer_id, escrow.worker_id):
        raise NotFoundError("Escrow not found")


def _require_payer(escrow: EscrowAccount, actor: Actor) -> None:
    _require_party(escrow, actor)
    if actor.id != escrow.payer_id:
        raise ForbiddenError("Only the homeowner who pays can do this")


async def _get_escrow(session: AsyncSession, escrow_id: UUID) -> EscrowAccount:
    escrow = await session.get(EscrowAccount, escrow_id)
    if escrow is None:
        raise NotFoundError("Escrow not found")
    return escrow


def _check_job_is_fundable(job: CoreJob) -> None:
    if job.job_source != "PLATFORM_BOOKED":
        raise ConflictError(
            "Only platform-booked jobs use escrow", error_code="JOB_NOT_ELIGIBLE"
        )
    if job.worker_id is None or job.status not in FUNDABLE_JOB_STATUSES:
        raise ConflictError(
            "The job needs an assigned worker and must not be finished",
            error_code="JOB_NOT_ELIGIBLE",
            details={"job_status": job.status},
        )


def _check_amount(job: CoreJob, gross_paise: int) -> None:
    """The final amount once the worker has set it, otherwise the estimate (if any)."""
    if job.final_amount_inr is not None:
        low = high = job.final_amount_inr * 100
    elif job.estimated_max_inr > 0:
        low, high = job.estimated_min_inr * 100, job.estimated_max_inr * 100
    else:
        return
    if not low <= gross_paise <= high:
        raise AppError(
            "The amount does not match the job",
            status_code=422,
            error_code="AMOUNT_OUT_OF_RANGE",
            details={"min_paise": low, "max_paise": high},
        )


@router.post("", status_code=201, response_model=EscrowOut)
async def create_escrow(
    body: EscrowCreate, request: Request, actor: UserActor, session: Session, key: IdempotencyKey
) -> JSONResponse:
    idempotent = IdempotentRequest.build(key, "create", actor, body)

    async def existing() -> Result | None:
        escrow = await session.scalar(
            select(EscrowAccount).where(EscrowAccount.job_id == body.job_id)
        )
        if escrow is None:
            return None
        if escrow.payer_id != actor.id:
            raise NotFoundError("Job not found")
        if replay := await service.find_replay(session, escrow.id, idempotent):
            return replay
        raise ConflictError("This job already has an escrow", error_code="ESCROW_EXISTS")

    if result := await existing():
        return await commit_and_respond(request, session, result)

    job = await fetch_job(request.app.state.core_client, body.job_id)
    if job.homeowner_id != actor.id:
        raise NotFoundError("Job not found")
    _check_job_is_fundable(job)
    _check_amount(job, body.gross_amount_paise)

    breakdown = service.calculate_breakdown(body.gross_amount_paise)
    escrow_id = uuid4()
    # Of two simultaneous requests, the second waits here and then inserts nothing.
    inserted = await session.scalar(
        insert(EscrowAccount)
        .values(
            id=escrow_id,
            job_id=job.id,
            home_id=job.home_id,
            payer_id=job.homeowner_id,
            worker_id=job.worker_id,
            gross_amount_paise=body.gross_amount_paise,
            platform_fee_paise=breakdown.platform_fee_paise,
            warranty_reserve_paise=breakdown.warranty_reserve_paise,
            worker_payout_paise=breakdown.worker_payout_paise,
            version=1,
        )
        .on_conflict_do_nothing(index_elements=[EscrowAccount.job_id])
        .returning(EscrowAccount.id)
    )
    if inserted is None:
        result = await existing()
        assert result is not None  # Escrows are never deleted.
        return await commit_and_respond(request, session, result)

    escrow = await service.lock_escrow(session, escrow_id)

    async def action() -> EscrowAccount:
        service.record_entry(
            session,
            escrow,
            event_type="ESCROW_CREATED",
            from_state=None,
            amount_paise=escrow.gross_amount_paise,
            actor=actor,
            key=key,
        )
        return escrow

    result = await service.run_once(session, escrow, idempotent, action, EscrowOut, 201)
    return await commit_and_respond(request, session, result)


@router.get("/job/{job_id}")
async def get_escrow_for_job(job_id: UUID, actor: UserActor, session: Session) -> EscrowDetail:
    escrow = await session.scalar(select(EscrowAccount).where(EscrowAccount.job_id == job_id))
    if escrow is None:
        raise NotFoundError("Escrow not found")
    if not actor.is_admin:
        _require_party(escrow, actor)
    ledger = await session.scalars(
        select(LedgerEntry).where(LedgerEntry.escrow_id == escrow.id).order_by(LedgerEntry.id)
    )
    disputes = await session.scalars(
        select(Dispute).where(Dispute.escrow_id == escrow.id).order_by(Dispute.created_at)
    )
    return EscrowDetail(
        escrow=EscrowOut.model_validate(escrow),
        ledger=[LedgerEntryOut.model_validate(entry) for entry in ledger],
        disputes=[DisputeOut.model_validate(dispute) for dispute in disputes],
    )


@router.post("/{escrow_id}/fund", response_model=EscrowOut)
async def fund_escrow(
    escrow_id: UUID, request: Request, actor: UserActor, session: Session, key: IdempotencyKey
) -> JSONResponse:
    idempotent = IdempotentRequest.build(key, "fund", actor)
    escrow = await _get_escrow(session, escrow_id)
    _require_payer(escrow, actor)
    if (
        escrow.status is EscrowStatus.CREATED
        and await service.find_replay(session, escrow_id, idempotent) is None
    ):
        # The job may have changed since the escrow was created. This runs
        # before the row is locked, so a slow core-api blocks nobody else.
        job = await fetch_job(request.app.state.core_client, escrow.job_id)
        _check_job_is_fundable(job)
        if job.worker_id != escrow.worker_id:
            raise ConflictError(
                "The job was reassigned after this escrow was created", error_code="WORKER_CHANGED"
            )

    escrow = await service.lock_escrow(session, escrow_id)

    async def action() -> EscrowAccount:
        await service.fund(session, escrow, actor, key)
        return escrow

    result = await service.run_once(session, escrow, idempotent, action, EscrowOut)
    return await commit_and_respond(request, session, result)


@router.post("/{escrow_id}/lock-proof", response_model=EscrowOut)
async def lock_proof(
    escrow_id: UUID,
    request: Request,
    actor: UserOrServiceActor,
    session: Session,
    key: IdempotencyKey,
) -> JSONResponse:
    """For the assigned worker, once core-api has their proof, or another service."""
    idempotent = IdempotentRequest.build(key, "lock-proof", actor)
    escrow = await _get_escrow(session, escrow_id)
    if not actor.is_service:
        _require_party(escrow, actor)
        if actor.id != escrow.worker_id:
            raise ForbiddenError("Only the assigned worker can do this")
        if (
            escrow.status is EscrowStatus.FUNDED
            and await service.find_replay(session, escrow_id, idempotent) is None
        ):
            job = await fetch_job(request.app.state.core_client, escrow.job_id)
            if job.status not in PROOF_JOB_STATUSES:
                raise ConflictError(
                    "Submit proof for the job first",
                    error_code="PROOF_NOT_SUBMITTED",
                    details={"job_status": job.status},
                )

    escrow = await service.lock_escrow(session, escrow_id)

    async def action() -> EscrowAccount:
        await service.lock_proof(session, escrow, actor, key)
        return escrow

    result = await service.run_once(session, escrow, idempotent, action, EscrowOut)
    return await commit_and_respond(request, session, result)


@router.post("/{escrow_id}/release", response_model=EscrowOut)
async def release_escrow(
    escrow_id: UUID, request: Request, actor: UserActor, session: Session, key: IdempotencyKey
) -> JSONResponse:
    escrow = await service.lock_escrow(session, escrow_id)
    _require_payer(escrow, actor)

    async def action() -> EscrowAccount:
        await service.release(session, escrow, actor, key)
        return escrow

    idempotent = IdempotentRequest.build(key, "release", actor)
    result = await service.run_once(session, escrow, idempotent, action, EscrowOut)
    return await commit_and_respond(request, session, result)


@router.post("/{escrow_id}/dispute", status_code=201, response_model=DisputeOut)
async def dispute_escrow(
    escrow_id: UUID,
    body: DisputeCreate,
    request: Request,
    actor: UserActor,
    session: Session,
    key: IdempotencyKey,
) -> JSONResponse:
    escrow = await service.lock_escrow(session, escrow_id)
    _require_party(escrow, actor)
    raised_by = actor.id
    assert raised_by is not None  # _require_party rejects it.

    async def action() -> Dispute:
        return await service.raise_dispute(
            session, escrow, actor, key, raised_by, body.reason, body.evidence_keys
        )

    idempotent = IdempotentRequest.build(key, "dispute", actor, body)
    result = await service.run_once(session, escrow, idempotent, action, DisputeOut, 201)
    return await commit_and_respond(request, session, result)
