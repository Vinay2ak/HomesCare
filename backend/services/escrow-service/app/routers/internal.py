"""Service-to-service routes. The gateway returns 404 for /internal/*."""

from uuid import UUID

from fastapi import APIRouter, Depends, Request
from sqlalchemy import select

from app.deps import Session
from app.models import EscrowAccount, EscrowStatus
from app.schemas import EscrowOut, InternalRelease
from app.services import escrow as service
from app.services.escrow import Actor
from homecare_shared.auth import verify_internal_service_key
from homecare_shared.exceptions import AppError, ConflictError, NotFoundError

router = APIRouter(
    prefix="/internal/escrows",
    dependencies=[Depends(verify_internal_service_key)],
    include_in_schema=False,
)


async def _find(session: Session, job_id: UUID) -> EscrowAccount:
    escrow = await session.scalar(select(EscrowAccount).where(EscrowAccount.job_id == job_id))
    if escrow is None:
        raise NotFoundError("Escrow not found", error_code="ESCROW_NOT_FOUND")
    return escrow


@router.get("/jobs/{job_id}", response_model=EscrowOut)
async def get_escrow_for_job(job_id: UUID, session: Session) -> EscrowAccount:
    return await _find(session, job_id)


@router.post("/jobs/{job_id}/release", response_model=EscrowOut)
async def release_for_approved_job(
    job_id: UUID, body: InternalRelease, request: Request, session: Session
) -> EscrowAccount:
    """Called by core-api when the homeowner approves the proof.

    Needs no Idempotency-Key: there is one release per job, and repeating it
    returns the released escrow unchanged.
    """
    escrow = await service.lock_escrow(session, (await _find(session, job_id)).id)
    if body.approved_by != escrow.payer_id:
        raise AppError(
            "The approver is not the payer", status_code=403, error_code="NOT_THE_PAYER"
        )
    if escrow.status is EscrowStatus.RELEASED:
        return escrow
    if body.final_amount_inr * 100 != escrow.gross_amount_paise:
        raise ConflictError(
            "The final amount differs from the amount held in escrow. Release the held amount "
            "from the escrow itself, or raise a dispute.",
            error_code="AMOUNT_MISMATCH",
            details={
                "escrow_id": str(escrow.id),
                "held_paise": escrow.gross_amount_paise,
                "final_paise": body.final_amount_inr * 100,
            },
        )
    actor = Actor(body.approved_by, "homeowner")
    if escrow.status is EscrowStatus.FUNDED:
        # core-api only approves jobs that have proof, so the lock is implied.
        await service.lock_proof(session, escrow, Actor(None, "service"), "core-approval:lock")
    await service.release(session, escrow, actor, "core-approval:release")
    await session.commit()
    request.app.state.outbox_wake.set()
    return escrow
