from uuid import UUID

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse

from app.deps import AdminActor, IdempotencyKey, Session, commit_and_respond
from app.models import Dispute
from app.schemas import DisputeOut, DisputeResolve
from app.services import escrow as service
from app.services.escrow import IdempotentRequest
from homecare_shared.exceptions import NotFoundError

router = APIRouter(prefix="/disputes", tags=["disputes"])


@router.post("/{dispute_id}/resolve", response_model=DisputeOut)
async def resolve_dispute(
    dispute_id: UUID,
    body: DisputeResolve,
    request: Request,
    actor: AdminActor,
    session: Session,
    key: IdempotencyKey,
) -> JSONResponse:
    dispute = await session.get(Dispute, dispute_id)
    if dispute is None:
        raise NotFoundError("Dispute not found")
    # The escrow lock also covers the dispute, which only changes under it.
    escrow = await service.lock_escrow(session, dispute.escrow_id)

    async def action() -> Dispute:
        return await service.resolve_dispute(
            session, escrow, dispute, actor, key, body.outcome, body.resolution_notes
        )

    idempotent = IdempotentRequest.build(key, f"resolve:{dispute_id}", actor, body)
    result = await service.run_once(session, escrow, idempotent, action, DisputeOut)
    return await commit_and_respond(request, session, result)
