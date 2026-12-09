"""Escrow domain operations.

Each function expects the escrow row to be locked by the caller's transaction
and never commits, so the state change, ledger row, idempotency record and
outbox event are saved together or not at all.
"""

import hashlib
import json
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Any
from uuid import UUID

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    Dispute,
    DisputeStatus,
    EscrowAccount,
    EscrowStatus,
    IdempotencyRecord,
    LedgerEntry,
    OutboxEvent,
)
from app.services.payments import get_provider
from app.services.state_machine import ensure_transition
from homecare_shared.db import utcnow
from homecare_shared.events import (
    EscrowDisputedEvent,
    EscrowEvent,
    EscrowFundedEvent,
    EscrowRefundedEvent,
    EscrowReleasedEvent,
)
from homecare_shared.exceptions import AppError, ConflictError, NotFoundError

BASIS_POINTS = 10_000
PLATFORM_FEE_BPS = 1_000
WARRANTY_RESERVE_BPS = 1_000
WARRANTY_RESERVE_CAP_PAISE = 200_000


@dataclass(frozen=True)
class Breakdown:
    platform_fee_paise: int
    warranty_reserve_paise: int
    worker_payout_paise: int


def calculate_breakdown(gross_paise: int) -> Breakdown:
    """Fee and reserve round down to a whole paisa; the worker gets the remainder."""
    fee = gross_paise * PLATFORM_FEE_BPS // BASIS_POINTS
    reserve = min(gross_paise * WARRANTY_RESERVE_BPS // BASIS_POINTS, WARRANTY_RESERVE_CAP_PAISE)
    return Breakdown(fee, reserve, gross_paise - fee - reserve)


@dataclass(frozen=True)
class Actor:
    id: UUID | None
    role: str

    @property
    def is_admin(self) -> bool:
        return self.role == "admin"

    @property
    def is_service(self) -> bool:
        return self.role == "service"


async def lock_escrow(session: AsyncSession, escrow_id: UUID) -> EscrowAccount:
    escrow = await session.scalar(
        select(EscrowAccount)
        .where(EscrowAccount.id == escrow_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if escrow is None:
        raise NotFoundError("Escrow not found")
    return escrow


# --- Idempotency -----------------------------------------------------------


@dataclass(frozen=True)
class IdempotentRequest:
    key: str
    fingerprint: str

    @classmethod
    def build(
        cls, key: str, operation: str, actor: Actor, body: BaseModel | None = None
    ) -> "IdempotentRequest":
        content = json.dumps(
            [operation, str(actor.id), body.model_dump(mode="json") if body else None],
            sort_keys=True,
        )
        return cls(key, hashlib.sha256(content.encode()).hexdigest())


@dataclass(frozen=True)
class Result:
    status_code: int
    content: dict[str, Any]
    replayed: bool


async def find_replay(
    session: AsyncSession, escrow_id: UUID, request: IdempotentRequest
) -> Result | None:
    record = await session.get(IdempotencyRecord, (escrow_id, request.key))
    if record is None:
        return None
    if record.fingerprint != request.fingerprint:
        raise AppError(
            "This Idempotency-Key was already used for a different request",
            status_code=422,
            error_code="IDEMPOTENCY_KEY_REUSED",
        )
    return Result(record.status_code, record.response, replayed=True)


async def run_once(
    session: AsyncSession,
    escrow: EscrowAccount,
    request: IdempotentRequest,
    action: Callable[[], Awaitable[object]],
    output: type[BaseModel],
    status_code: int = 200,
) -> Result:
    """Run `action` and store its result, or return the result already stored.

    Failed requests are not stored, so they can be retried with the same key.
    """
    if replay := await find_replay(session, escrow.id, request):
        return replay
    entity = await action()
    await session.flush()  # Sets version, updated_at and generated IDs.
    content = output.model_validate(entity).model_dump(mode="json")
    session.add(
        IdempotencyRecord(
            escrow_id=escrow.id,
            key=request.key,
            fingerprint=request.fingerprint,
            status_code=status_code,
            response=content,
        )
    )
    return Result(status_code, content, replayed=False)


# --- Transitions -----------------------------------------------------------


def record_entry(
    session: AsyncSession,
    escrow: EscrowAccount,
    *,
    event_type: str,
    from_state: EscrowStatus | None,
    amount_paise: int,
    actor: Actor,
    key: str,
    metadata: dict[str, Any] | None = None,
) -> None:
    session.add(
        LedgerEntry(
            escrow_id=escrow.id,
            event_type=event_type,
            from_state=from_state,
            to_state=escrow.status,
            amount_paise=amount_paise,
            actor_id=actor.id,
            actor_role=actor.role,
            idempotency_key=key,
            metadata_json=metadata or {},
        )
    )


async def _transition(
    session: AsyncSession, escrow: EscrowAccount, target: EscrowStatus, **entry: Any
) -> None:
    previous = escrow.status
    ensure_transition(previous, target)
    escrow.status = target
    record_entry(session, escrow, from_state=previous, **entry)
    await session.flush()


def _event_fields(escrow: EscrowAccount, amount_paise: int) -> dict[str, Any]:
    return {
        "escrow_id": escrow.id,
        "job_id": escrow.job_id,
        "homeowner_id": escrow.payer_id,
        "technician_id": escrow.worker_id,
        "amount_minor": amount_paise,
        "currency": escrow.currency,
    }


def _emit(session: AsyncSession, event: EscrowEvent) -> None:
    session.add(OutboxEvent(payload=event.model_dump(mode="json")))


async def fund(session: AsyncSession, escrow: EscrowAccount, actor: Actor, key: str) -> None:
    # Checked before the provider is called, so a refused request moves no money.
    ensure_transition(escrow.status, EscrowStatus.FUNDED)
    reference = await get_provider(escrow.payment_provider).capture(escrow)
    escrow.external_reference_id = reference
    await _transition(
        session,
        escrow,
        EscrowStatus.FUNDED,
        event_type="ESCROW_FUNDED",
        amount_paise=escrow.gross_amount_paise,
        actor=actor,
        key=key,
        metadata={"payment_reference": reference},
    )
    _emit(
        session,
        EscrowFundedEvent(
            **_event_fields(escrow, escrow.gross_amount_paise), payment_reference=reference
        ),
    )


async def lock_proof(session: AsyncSession, escrow: EscrowAccount, actor: Actor, key: str) -> None:
    await _transition(
        session,
        escrow,
        EscrowStatus.PROOF_LOCKED,
        event_type="PROOF_LOCKED",
        amount_paise=escrow.gross_amount_paise,
        actor=actor,
        key=key,
    )


async def release(
    session: AsyncSession,
    escrow: EscrowAccount,
    actor: Actor,
    key: str,
    dispute: Dispute | None = None,
) -> None:
    """A disputed escrow is released only by resolving its dispute."""
    ensure_transition(escrow.status, EscrowStatus.RELEASED)
    if escrow.status is EscrowStatus.DISPUTED and dispute is None:
        raise ConflictError(
            "A disputed escrow is released only when an admin resolves the dispute",
            error_code="INVALID_STATE_TRANSITION",
            details={"from_state": escrow.status, "to_state": EscrowStatus.RELEASED},
        )
    reference = await get_provider(escrow.payment_provider).pay_out(escrow)
    await _transition(
        session,
        escrow,
        EscrowStatus.RELEASED,
        event_type="ESCROW_RELEASED",
        amount_paise=escrow.worker_payout_paise,
        actor=actor,
        key=key,
        metadata={
            **({"dispute_id": str(dispute.id)} if dispute else {}),
            "payout_reference": reference,
            "platform_fee_paise": escrow.platform_fee_paise,
            "warranty_reserve_paise": escrow.warranty_reserve_paise,
        },
    )
    _emit(
        session,
        EscrowReleasedEvent(
            **_event_fields(escrow, escrow.worker_payout_paise), payout_reference=reference
        ),
    )


async def _refund(
    session: AsyncSession,
    escrow: EscrowAccount,
    actor: Actor,
    key: str,
    dispute: Dispute,
    reason: str,
) -> None:
    ensure_transition(escrow.status, EscrowStatus.REFUNDED)
    reference = await get_provider(escrow.payment_provider).refund(escrow)
    await _transition(
        session,
        escrow,
        EscrowStatus.REFUNDED,
        event_type="ESCROW_REFUNDED",
        amount_paise=escrow.gross_amount_paise,
        actor=actor,
        key=key,
        metadata={"dispute_id": str(dispute.id), "refund_reference": reference},
    )
    _emit(
        session,
        EscrowRefundedEvent(
            **_event_fields(escrow, escrow.gross_amount_paise),
            refund_reference=reference,
            reason=reason,
        ),
    )


async def raise_dispute(
    session: AsyncSession,
    escrow: EscrowAccount,
    actor: Actor,
    key: str,
    raised_by: UUID,
    reason: str,
    evidence_keys: list[str],
) -> Dispute:
    ensure_transition(escrow.status, EscrowStatus.DISPUTED)
    dispute = Dispute(
        escrow_id=escrow.id,
        job_id=escrow.job_id,
        raised_by_id=raised_by,
        reason=reason,
        evidence_keys=evidence_keys,
    )
    session.add(dispute)
    await session.flush()
    await _transition(
        session,
        escrow,
        EscrowStatus.DISPUTED,
        event_type="ESCROW_DISPUTED",
        amount_paise=escrow.gross_amount_paise,
        actor=actor,
        key=key,
        metadata={"dispute_id": str(dispute.id)},
    )
    _emit(
        session,
        EscrowDisputedEvent(
            **_event_fields(escrow, escrow.gross_amount_paise), raised_by=raised_by, reason=reason
        ),
    )
    return dispute


async def resolve_dispute(
    session: AsyncSession,
    escrow: EscrowAccount,
    dispute: Dispute,
    actor: Actor,
    key: str,
    outcome: EscrowStatus,
    notes: str,
) -> Dispute:
    if outcome is EscrowStatus.RELEASED:
        await release(session, escrow, actor, key, dispute)
        dispute.status = DisputeStatus.RESOLVED_RELEASE
    else:
        await _refund(session, escrow, actor, key, dispute, notes)
        dispute.status = DisputeStatus.RESOLVED_REFUND
    dispute.resolution_notes = notes
    dispute.resolved_by_id = actor.id
    dispute.resolved_at = utcnow()
    return dispute
