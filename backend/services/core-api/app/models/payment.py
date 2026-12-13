"""HomeCare's own fees. The technician's money never passes through here."""

from datetime import datetime
from enum import StrEnum
from uuid import UUID, uuid4

from sqlalchemy import CheckConstraint, ForeignKey, Index, String, text
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base
from homecare_shared.db import enum_type, utcnow


class PaymentKind(StrEnum):
    # For one quote check.
    CHECK = "CHECK"
    # The Parent Home Plan.
    PLAN = "PLAN"


class PaymentStatus(StrEnum):
    PENDING = "PENDING"
    PAID = "PAID"
    # Nobody paid in time, or it was replaced by another link.
    CLOSED = "CLOSED"


class PaymentProvider(StrEnum):
    # A page of our own, on which no money moves.
    SIMULATED = "SIMULATED"
    RAZORPAY_TEST = "RAZORPAY_TEST"
    RAZORPAY_LIVE = "RAZORPAY_LIVE"


class HomePlan(Base):
    """A year in which several quote checks for one home need no fee of their own."""

    __tablename__ = "home_plans"
    __table_args__ = (
        CheckConstraint("checks_total > 0", name="checks_positive"),
        CheckConstraint("ends_at > starts_at", name="ends_later"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    home_id: Mapped[UUID] = mapped_column(ForeignKey("homes.id"), index=True)
    checks_total: Mapped[int]
    starts_at: Mapped[datetime]
    ends_at: Mapped[datetime]


class Payment(Base):
    """One payment link for one fee."""

    __tablename__ = "payments"
    __table_args__ = (
        CheckConstraint("amount_paise > 0", name="amount_positive"),
        CheckConstraint("(status = 'PAID') = (paid_at IS NOT NULL)", name="paid_at_when_paid"),
        CheckConstraint("kind = 'PLAN' OR quote_check_id IS NOT NULL", name="check_has_quote"),
        # Two open links for the same thing could both be paid.
        Index(
            "uq_payments_open_quote",
            "quote_check_id",
            unique=True,
            postgresql_where=text("status = 'PENDING'"),
        ),
        Index(
            "uq_payments_open_plan",
            "home_id",
            unique=True,
            postgresql_where=text("status = 'PENDING' AND kind = 'PLAN'"),
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    kind: Mapped[PaymentKind] = mapped_column(enum_type(PaymentKind, "kind"))
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    home_id: Mapped[UUID] = mapped_column(ForeignKey("homes.id"), index=True)
    # With a plan: the check that the plan should cover at once, if any.
    quote_check_id: Mapped[UUID | None] = mapped_column(ForeignKey("quote_checks.id"), index=True)
    amount_paise: Mapped[int]
    status: Mapped[PaymentStatus] = mapped_column(
        enum_type(PaymentStatus, "status"), default=PaymentStatus.PENDING
    )
    provider: Mapped[PaymentProvider] = mapped_column(enum_type(PaymentProvider, "provider"))
    link_id: Mapped[str] = mapped_column(String(64), unique=True)
    link_url: Mapped[str] = mapped_column(String(300))
    # The provider's reference for the money, to find it on their side.
    provider_payment_id: Mapped[str | None] = mapped_column(String(64), unique=True)
    # The plan this payment bought.
    plan_id: Mapped[UUID | None] = mapped_column(ForeignKey("home_plans.id"), unique=True)
    expires_at: Mapped[datetime]
    paid_at: Mapped[datetime | None]
    created_at: Mapped[datetime] = mapped_column(default=utcnow)


class WebhookEvent(Base):
    """Payment messages already dealt with. The provider may send each one several times."""

    __tablename__ = "webhook_events"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    event_type: Mapped[str] = mapped_column(String(64))
    received_at: Mapped[datetime] = mapped_column(default=utcnow)
