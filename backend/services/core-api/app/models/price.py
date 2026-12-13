from datetime import date, datetime
from enum import StrEnum
from uuid import UUID, uuid4

from sqlalchemy import CheckConstraint, ForeignKey, Index, Numeric, String
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base
from app.models.home import AcType
from app.models.quote import QuoteItem, Verdict
from homecare_shared.db import enum_type, utcnow


class PriceSource(StrEnum):
    # From an imported file.
    SEED = "SEED"
    # Typed in by an admin.
    MANUAL = "MANUAL"
    # From a quote that a family approved.
    CHECK = "CHECK"


class PriceStatus(StrEnum):
    # An admin has to look at it first.
    WAITING = "WAITING"
    # Counts for the fair ranges.
    IN_USE = "IN_USE"
    LEFT_OUT = "LEFT_OUT"


class PricePoint(Base):
    """One real price of one job. Never an estimate."""

    __tablename__ = "price_points"
    __table_args__ = (
        CheckConstraint("quoted_amount_paise > 0", name="quoted_positive"),
        CheckConstraint("final_amount_paise > 0", name="final_positive"),
        CheckConstraint("item <> 'other'", name="comparable"),
        Index("ix_price_points_status_item_city", "status", "item", "city"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    item: Mapped[QuoteItem] = mapped_column(enum_type(QuoteItem, "item"))
    quoted_amount_paise: Mapped[int]
    # What was paid in the end, if known.
    final_amount_paise: Mapped[int | None]
    # Both in the spelling of `services/places.py`. The state is null where nobody gave it.
    city: Mapped[str] = mapped_column(String(80))
    state: Mapped[str | None] = mapped_column(String(40))
    area: Mapped[str | None] = mapped_column(String(80))
    brand: Mapped[str | None] = mapped_column(String(80))
    ac_type: Mapped[AcType | None] = mapped_column(enum_type(AcType, "ac_type"))
    tonnage: Mapped[float | None] = mapped_column(Numeric(2, 1, asdecimal=False))
    is_inverter: Mapped[bool | None]
    ac_age_years: Mapped[int | None]
    fault_category: Mapped[str | None] = mapped_column(String(80))
    quoted_on: Mapped[date]
    source: Mapped[PriceSource] = mapped_column(enum_type(PriceSource, "source"))
    status: Mapped[PriceStatus] = mapped_column(enum_type(PriceStatus, "status"))
    # Made from the price itself, so that importing a file twice adds nothing.
    fingerprint: Mapped[str] = mapped_column(String(64), unique=True)
    # Both only for CHECK. The verdict tells the admin how a reviewer judged this price.
    quote_check_id: Mapped[UUID | None] = mapped_column(ForeignKey("quote_checks.id"), index=True)
    verdict: Mapped[Verdict | None] = mapped_column(enum_type(Verdict, "verdict"))
    # The admin who added it, or who last decided whether it counts.
    decided_by_id: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(default=utcnow)
