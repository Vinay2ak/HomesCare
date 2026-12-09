from datetime import datetime
from typing import Annotated, Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from app.models import DisputeStatus, EscrowStatus, PaymentProviderName

MAX_GROSS_PAISE = 1_000_000_000  # INR 1 crore, the same limit core-api sets on jobs.

# Postgres text cannot hold NUL.
LongText = Annotated[
    str,
    StringConstraints(strip_whitespace=True, min_length=1, max_length=4000, pattern=r"^[^\x00]*$"),
]
PhotoKey = Annotated[
    str, StringConstraints(max_length=256, pattern=r"^[A-Za-z0-9_-]+([/.][A-Za-z0-9_-]+)*$")
]


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Output(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class EscrowCreate(Input):
    job_id: UUID
    # Strict: 10000.0 and "10000" are rejected, not converted.
    gross_amount_paise: int = Field(strict=True, ge=100, le=MAX_GROSS_PAISE)


class DisputeCreate(Input):
    reason: LongText
    evidence_keys: list[PhotoKey] = Field(min_length=1, max_length=20)


class DisputeResolve(Input):
    outcome: Literal[EscrowStatus.RELEASED, EscrowStatus.REFUNDED]
    resolution_notes: LongText


class InternalRelease(Input):
    approved_by: UUID
    final_amount_inr: int = Field(strict=True, gt=0)


class EscrowOut(Output):
    id: UUID
    job_id: UUID
    home_id: UUID
    payer_id: UUID
    worker_id: UUID
    gross_amount_paise: int
    platform_fee_paise: int
    warranty_reserve_paise: int
    worker_payout_paise: int
    currency: str
    status: EscrowStatus
    payment_provider: PaymentProviderName
    external_reference_id: str | None
    version: int
    created_at: datetime
    updated_at: datetime


class LedgerEntryOut(Output):
    id: int
    event_type: str
    from_state: EscrowStatus | None
    to_state: EscrowStatus
    amount_paise: int
    actor_id: UUID | None
    actor_role: str
    idempotency_key: str
    metadata_json: dict[str, Any]
    created_at: datetime


class DisputeOut(Output):
    id: UUID
    escrow_id: UUID
    job_id: UUID
    raised_by_id: UUID
    reason: str
    evidence_keys: list[str]
    status: DisputeStatus
    resolution_notes: str | None
    resolved_by_id: UUID | None
    created_at: datetime
    resolved_at: datetime | None


class EscrowDetail(BaseModel):
    escrow: EscrowOut
    ledger: list[LedgerEntryOut]
    disputes: list[DisputeOut]
