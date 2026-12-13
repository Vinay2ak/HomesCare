from datetime import date, datetime
from enum import StrEnum
from uuid import UUID, uuid4

from sqlalchemy import CheckConstraint, ForeignKey, Numeric, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base
from app.tokens import new_passport_slug, new_secret_token
from homecare_shared.crypto import EncryptedText
from homecare_shared.db import enum_type, utcnow


class AssetCategory(StrEnum):
    AC = "AC"
    GEYSER = "GEYSER"
    ELECTRICAL_DB = "ELECTRICAL_DB"
    PLUMBING = "PLUMBING"
    RO = "RO"
    OTHER = "OTHER"


class AssetHealth(StrEnum):
    HEALTHY = "HEALTHY"
    SERVICE_DUE = "SERVICE_DUE"
    NEEDS_REPAIR = "NEEDS_REPAIR"


class AcType(StrEnum):
    SPLIT = "SPLIT"
    WINDOW = "WINDOW"


class Home(Base):
    __tablename__ = "homes"
    __table_args__ = (
        CheckConstraint("home_health_score BETWEEN 0 AND 100", name="health_score_range"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    owner_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), index=True)
    nickname: Mapped[str] = mapped_column(EncryptedText("homes.nickname"))
    address_line: Mapped[str] = mapped_column(EncryptedText("homes.address_line"))
    city: Mapped[str] = mapped_column(String(80))
    society_name: Mapped[str | None] = mapped_column(EncryptedText("homes.society_name"))
    flat_number: Mapped[str | None] = mapped_column(EncryptedText("homes.flat_number"))
    home_health_score: Mapped[int] = mapped_column(default=85, server_default="85")
    public_passport_slug: Mapped[str] = mapped_column(
        String(32), unique=True, default=new_passport_slug
    )
    created_at: Mapped[datetime] = mapped_column(default=utcnow)

    rooms: Mapped[list["Room"]] = relationship(lazy="raise", order_by="Room.name")
    assets: Mapped[list["Asset"]] = relationship(lazy="raise", order_by="Asset.category")


class Room(Base):
    __tablename__ = "rooms"

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    home_id: Mapped[UUID] = mapped_column(ForeignKey("homes.id"), index=True)
    name: Mapped[str] = mapped_column(String(80))
    floor: Mapped[str | None] = mapped_column(String(20))


class Asset(Base):
    __tablename__ = "assets"

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    home_id: Mapped[UUID] = mapped_column(ForeignKey("homes.id"), index=True)
    room_id: Mapped[UUID | None] = mapped_column(ForeignKey("rooms.id"), index=True)
    category: Mapped[AssetCategory] = mapped_column(enum_type(AssetCategory, "category"))
    brand: Mapped[str | None] = mapped_column(String(80))
    model_number: Mapped[str | None] = mapped_column(String(80))
    serial_number: Mapped[str | None] = mapped_column(String(80))
    purchase_date: Mapped[date | None]
    warranty_expiry: Mapped[date | None]
    qr_code_token: Mapped[str] = mapped_column(String(64), unique=True, default=new_secret_token)
    health_status: Mapped[AssetHealth] = mapped_column(
        enum_type(AssetHealth, "health_status"), default=AssetHealth.HEALTHY
    )
    last_serviced_at: Mapped[datetime | None]
    # Only for an AC, and empty until its first quote check.
    ac_type: Mapped[AcType | None] = mapped_column(enum_type(AcType, "ac_type"))
    tonnage: Mapped[float | None] = mapped_column(Numeric(2, 1, asdecimal=False))
    is_inverter: Mapped[bool | None]
    purchase_year: Mapped[int | None]
