from datetime import datetime
from enum import StrEnum
from uuid import UUID, uuid4

from sqlalchemy import CheckConstraint, ForeignKey, String, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base
from app.models.home import Asset
from homecare_shared.crypto import EncryptedText
from homecare_shared.db import enum_type, utcnow


class QuoteStatus(StrEnum):
    LINK_SENT = "LINK_SENT"
    UPLOADED = "UPLOADED"
    IN_REVIEW = "IN_REVIEW"
    VERDICT_READY = "VERDICT_READY"
    APPROVED = "APPROVED"
    # A new check, whose `revision_of_id` is this one, waits for the new quote.
    REVISION_REQUESTED = "REVISION_REQUESTED"
    REJECTED = "REJECTED"
    # HomeCare's fee is paid, or a plan covers it. The technician is paid by the family directly.
    PAID = "PAID"
    # The family said how it went, but the fault is not fixed yet.
    OUTCOME_RECORDED = "OUTCOME_RECORDED"
    CLOSED = "CLOSED"


# Every status in which the family has agreed to the quote.
AGREED = (
    QuoteStatus.APPROVED,
    QuoteStatus.PAID,
    QuoteStatus.OUTCOME_RECORDED,
    QuoteStatus.CLOSED,
)


class Verdict(StrEnum):
    """About a price, never about a person. The worst line decides the whole quote."""

    FAIR = "FAIR"
    OVERPRICED = "OVERPRICED"
    LEAK_TEST_FIRST = "LEAK_TEST_FIRST"
    GAUGE_PHOTO_FIRST = "GAUGE_PHOTO_FIRST"
    # The reviewer cannot tell from what was sent.
    UNCLEAR = "UNCLEAR"


class VerdictSource(StrEnum):
    REVIEWER = "REVIEWER"
    # The rules or the price book suggested something, and the reviewer agreed with all of it.
    BOTH = "BOTH"


class QuoteItem(StrEnum):
    """What a quote can charge for. The price book uses the same codes."""

    VISIT_FEE = "visit_fee"
    SERVICE_DRY = "service_dry"
    SERVICE_WET = "service_wet"
    GAS_REFILL_R32 = "gas_refill_R32"
    GAS_REFILL_R22 = "gas_refill_R22"
    LEAK_FIX_BRAZING = "leak_fix_brazing"
    CAPACITOR = "capacitor"
    FAN_MOTOR = "fan_motor"
    PCB_REPAIR = "PCB_repair"
    COMPRESSOR = "compressor"
    OTHER = "other"


class QuoteFilePurpose(StrEnum):
    """Same values as in ai-media-service, which stores the files."""

    QUOTE_PHOTO = "QUOTE_PHOTO"
    GAUGE_PHOTO = "GAUGE_PHOTO"
    FAULT_CLIP = "FAULT_CLIP"


class QuoteEventType(StrEnum):
    CREATED = "CREATED"
    LINK_RENEWED = "LINK_RENEWED"
    LINK_OPENED = "LINK_OPENED"
    QUOTE_SENT = "QUOTE_SENT"
    REVIEW_STARTED = "REVIEW_STARTED"
    VERDICT_GIVEN = "VERDICT_GIVEN"
    APPROVED = "APPROVED"
    REVISION_REQUESTED = "REVISION_REQUESTED"
    REJECTED = "REJECTED"
    PAID = "PAID"
    OUTCOME_RECORDED = "OUTCOME_RECORDED"
    CLOSED = "CLOSED"


class QuoteCheck(Base):
    """A repair quote that the family wants checked before anyone pays it."""

    __tablename__ = "quote_checks"

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    home_id: Mapped[UUID] = mapped_column(ForeignKey("homes.id"), index=True)
    asset_id: Mapped[UUID] = mapped_column(ForeignKey("assets.id"), index=True)
    created_by_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    status: Mapped[QuoteStatus] = mapped_column(
        enum_type(QuoteStatus, "status"), default=QuoteStatus.LINK_SENT
    )
    # Signed, see `services/guest_links.py`.
    link_token: Mapped[str] = mapped_column(String(64), unique=True)
    link_expires_at: Mapped[datetime]
    # SHA-256 of the key made by the first phone that opened the link.
    device_key_hash: Mapped[str | None] = mapped_column(String(64), unique=True)
    opened_at: Mapped[datetime | None]
    sent_at: Mapped[datetime | None]
    # 30 working minutes after it was sent.
    review_due_at: Mapped[datetime | None] = mapped_column(index=True)
    reviewer_id: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"))
    # When the family approved it, rejected it or asked for a new quote.
    decided_at: Mapped[datetime | None]
    # Where the technician wants to be paid, if they said so with the quote.
    technician_upi_id: Mapped[str | None] = mapped_column(
        EncryptedText("quote_checks.technician_upi_id")
    )
    # When HomeCare's fee was settled, and by which plan unless it was paid for this check.
    paid_at: Mapped[datetime | None] = mapped_column(index=True)
    plan_id: Mapped[UUID | None] = mapped_column(ForeignKey("home_plans.id"), index=True)
    # The earlier quote for the same repair. Each one has its own link, files and verdict.
    revision_of_id: Mapped[UUID | None] = mapped_column(ForeignKey("quote_checks.id"), unique=True)
    created_at: Mapped[datetime] = mapped_column(default=utcnow)

    asset: Mapped[Asset] = relationship(lazy="raise")
    lines: Mapped[list["QuoteLine"]] = relationship(lazy="raise", order_by="QuoteLine.position")
    files: Mapped[list["QuoteFile"]] = relationship(lazy="raise", order_by="QuoteFile.created_at")
    verdict: Mapped["QuoteVerdict | None"] = relationship(lazy="raise")
    outcome: Mapped["QuoteOutcome | None"] = relationship(lazy="raise")
    previous: Mapped["QuoteCheck | None"] = relationship(
        lazy="raise", remote_side=[id], back_populates="next_version"
    )
    next_version: Mapped["QuoteCheck | None"] = relationship(
        lazy="raise", back_populates="previous", uselist=False
    )

    @property
    def result(self) -> Verdict | None:
        return self.verdict.verdict if self.verdict else None

    @property
    def is_paid_by_plan(self) -> bool:
        return self.plan_id is not None

    @property
    def next_version_id(self) -> UUID | None:
        return self.next_version.id if self.next_version else None

    @property
    def asked(self) -> str | None:
        """What the family wants answered in this new quote."""
        return self.previous.verdict.ask if self.previous and self.previous.verdict else None


class QuoteLine(Base):
    __tablename__ = "quote_lines"
    __table_args__ = (
        CheckConstraint("amount_paise > 0", name="amount_positive"),
        CheckConstraint(
            "num_nonnulls(fair_min_paise, fair_max_paise) = 0 OR "
            "(fair_min_paise > 0 AND fair_min_paise <= fair_max_paise)",
            name="fair_range",
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    quote_check_id: Mapped[UUID] = mapped_column(ForeignKey("quote_checks.id"), index=True)
    position: Mapped[int]
    item: Mapped[QuoteItem] = mapped_column(enum_type(QuoteItem, "item"))
    # Only for "other".
    description: Mapped[str | None] = mapped_column(String(120))
    amount_paise: Mapped[int]
    # Read from the photo of the quote by the reviewer, because nobody typed it.
    added_by_reviewer: Mapped[bool] = mapped_column(default=False, server_default=text("false"))
    # Null until the verdict. The range is only for an overpriced line.
    verdict: Mapped[Verdict | None] = mapped_column(enum_type(Verdict, "verdict"))
    fair_min_paise: Mapped[int | None]
    fair_max_paise: Mapped[int | None]
    # What the rules and the price book said at that moment, to compare with the reviewer.
    suggested: Mapped[Verdict | None] = mapped_column(enum_type(Verdict, "suggested"))
    reason: Mapped[str | None] = mapped_column(String(300))


class QuoteVerdict(Base):
    """What a reviewer told the family about one quote. Never changed afterwards."""

    __tablename__ = "quote_verdicts"

    quote_check_id: Mapped[UUID] = mapped_column(ForeignKey("quote_checks.id"), primary_key=True)
    verdict: Mapped[Verdict] = mapped_column(enum_type(Verdict, "verdict"))
    reason: Mapped[str] = mapped_column(String(600))
    # What the family should ask the technician.
    ask: Mapped[str | None] = mapped_column(String(300))
    # For reviewers only.
    note: Mapped[str | None] = mapped_column(String(1000))
    source: Mapped[VerdictSource] = mapped_column(enum_type(VerdictSource, "source"))
    reviewer_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(default=utcnow)


class QuoteOutcome(Base):
    """How the repair ended, in the family's words."""

    __tablename__ = "quote_outcomes"
    __table_args__ = (
        CheckConstraint("original_amount_paise > 0", name="original_positive"),
        CheckConstraint("final_amount_paise >= 0", name="final_not_negative"),
    )

    quote_check_id: Mapped[UUID] = mapped_column(ForeignKey("quote_checks.id"), primary_key=True)
    # The first quote for this repair, before any check.
    original_amount_paise: Mapped[int]
    # What the technician was paid in the end.
    final_amount_paise: Mapped[int]
    is_fixed: Mapped[bool]
    recorded_at: Mapped[datetime] = mapped_column(index=True)


class QuoteFile(Base):
    """A photo or clip that ai-media-service has checked. It keeps the file itself."""

    __tablename__ = "quote_files"

    # The upload's ID in ai-media-service.
    id: Mapped[UUID] = mapped_column(primary_key=True)
    quote_check_id: Mapped[UUID] = mapped_column(ForeignKey("quote_checks.id"), index=True)
    purpose: Mapped[QuoteFilePurpose] = mapped_column(enum_type(QuoteFilePurpose, "purpose"))
    # The code that was on screen during a live capture. Null for a gallery file.
    capture_code: Mapped[str | None] = mapped_column(String(4))
    created_at: Mapped[datetime] = mapped_column(default=utcnow)

    @property
    def is_live(self) -> bool:
        return self.capture_code is not None


class QuoteEvent(Base):
    """Append-only: what happened to a check, and who did it."""

    __tablename__ = "quote_events"

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    quote_check_id: Mapped[UUID] = mapped_column(ForeignKey("quote_checks.id"), index=True)
    event_type: Mapped[QuoteEventType] = mapped_column(enum_type(QuoteEventType, "event_type"))
    # Null when the link's holder did it.
    user_id: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"))
    occurred_at: Mapped[datetime] = mapped_column(default=utcnow)
