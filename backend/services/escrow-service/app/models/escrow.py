"""Escrow tables. Every amount is an integer number of paise (INR 100 = 10000)."""

from datetime import datetime
from enum import StrEnum
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import (
    JSON,
    BigInteger,
    CheckConstraint,
    ForeignKey,
    Identity,
    Index,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base
from homecare_shared.db import enum_type, utcnow


class EscrowStatus(StrEnum):
    CREATED = "CREATED"
    FUNDED = "FUNDED"
    PROOF_LOCKED = "PROOF_LOCKED"
    RELEASED = "RELEASED"
    DISPUTED = "DISPUTED"
    REFUNDED = "REFUNDED"


class PaymentProviderName(StrEnum):
    SIMULATED = "SIMULATED"
    RAZORPAY_ROUTE = "RAZORPAY_ROUTE"


class DisputeStatus(StrEnum):
    OPEN = "OPEN"
    UNDER_REVIEW = "UNDER_REVIEW"
    RESOLVED_RELEASE = "RESOLVED_RELEASE"
    RESOLVED_REFUND = "RESOLVED_REFUND"
    PARTIAL_SPLIT = "PARTIAL_SPLIT"


class EscrowAccount(Base):
    __tablename__ = "escrow_accounts"
    __table_args__ = (
        CheckConstraint(
            "gross_amount_paise > 0 AND platform_fee_paise >= 0 "
            "AND warranty_reserve_paise >= 0 AND worker_payout_paise >= 0",
            name="amounts_not_negative",
        ),
        CheckConstraint(
            "platform_fee_paise + warranty_reserve_paise + worker_payout_paise "
            "= gross_amount_paise",
            name="breakdown_adds_up",
        ),
        CheckConstraint("currency = 'INR'", name="currency_inr"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    # These refer to the core schema, so there are no foreign keys.
    job_id: Mapped[UUID] = mapped_column(unique=True, index=True)
    home_id: Mapped[UUID]
    payer_id: Mapped[UUID]
    worker_id: Mapped[UUID]
    gross_amount_paise: Mapped[int] = mapped_column(BigInteger)
    platform_fee_paise: Mapped[int] = mapped_column(BigInteger)
    warranty_reserve_paise: Mapped[int] = mapped_column(BigInteger)
    worker_payout_paise: Mapped[int] = mapped_column(BigInteger)
    currency: Mapped[str] = mapped_column(String(3), default="INR")
    status: Mapped[EscrowStatus] = mapped_column(
        enum_type(EscrowStatus, "status"), default=EscrowStatus.CREATED
    )
    payment_provider: Mapped[PaymentProviderName] = mapped_column(
        enum_type(PaymentProviderName, "payment_provider"), default=PaymentProviderName.SIMULATED
    )
    external_reference_id: Mapped[str | None] = mapped_column(String(128))
    version: Mapped[int] = mapped_column()
    created_at: Mapped[datetime] = mapped_column(default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(default=utcnow, onupdate=utcnow)

    # SQLAlchemy increments this and adds "WHERE version = ..." to each UPDATE.
    __mapper_args__ = {"version_id_col": version}


class LedgerEntry(Base):
    """Append-only: a database trigger rejects UPDATE, DELETE and TRUNCATE."""

    __tablename__ = "ledger_entries"
    __table_args__ = (UniqueConstraint("escrow_id", "idempotency_key"),)

    # A sequence, so entries written in one transaction keep their order.
    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    escrow_id: Mapped[UUID] = mapped_column(ForeignKey("escrow_accounts.id"))
    event_type: Mapped[str] = mapped_column(String(40))
    from_state: Mapped[EscrowStatus | None] = mapped_column(enum_type(EscrowStatus, "from_state"))
    to_state: Mapped[EscrowStatus] = mapped_column(enum_type(EscrowStatus, "to_state"))
    amount_paise: Mapped[int] = mapped_column(BigInteger)
    actor_id: Mapped[UUID | None]  # None when another service acted on its own behalf.
    actor_role: Mapped[str] = mapped_column(String(32))
    idempotency_key: Mapped[str] = mapped_column(String(160))
    metadata_json: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict)
    created_at: Mapped[datetime] = mapped_column(default=utcnow)


class Dispute(Base):
    __tablename__ = "disputes"

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    escrow_id: Mapped[UUID] = mapped_column(ForeignKey("escrow_accounts.id"), index=True)
    job_id: Mapped[UUID]
    raised_by_id: Mapped[UUID]
    reason: Mapped[str] = mapped_column(Text)
    evidence_keys: Mapped[list[str]] = mapped_column(JSONB)
    status: Mapped[DisputeStatus] = mapped_column(
        enum_type(DisputeStatus, "status"), default=DisputeStatus.OPEN
    )
    resolution_notes: Mapped[str | None] = mapped_column(Text)
    resolved_by_id: Mapped[UUID | None]
    created_at: Mapped[datetime] = mapped_column(default=utcnow)
    resolved_at: Mapped[datetime | None]


class IdempotencyRecord(Base):
    """The response first returned for a key, so that a replay returns the same one."""

    __tablename__ = "idempotency_records"

    escrow_id: Mapped[UUID] = mapped_column(ForeignKey("escrow_accounts.id"), primary_key=True)
    key: Mapped[str] = mapped_column(String(160), primary_key=True)
    fingerprint: Mapped[str] = mapped_column(String(64))
    status_code: Mapped[int]
    # JSON rather than JSONB, which would reorder the fields.
    response: Mapped[dict[str, Any]] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(default=utcnow)


class OutboxEvent(Base):
    """Events saved with the state change they describe, then relayed to Redis."""

    __tablename__ = "outbox_events"
    __table_args__ = (
        Index("ix_outbox_events_unpublished", "id", postgresql_where=text("published_at IS NULL")),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    payload: Mapped[dict[str, Any]] = mapped_column(JSONB)
    created_at: Mapped[datetime] = mapped_column(default=utcnow)
    published_at: Mapped[datetime | None]
