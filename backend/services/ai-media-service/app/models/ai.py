from datetime import datetime
from enum import StrEnum
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import CheckConstraint, Float, String, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base
from homecare_shared.crypto import EncryptedJson, EncryptedText
from homecare_shared.db import enum_type, utcnow


class MediaPurpose(StrEnum):
    DIAGNOSIS = "DIAGNOSIS"
    BEFORE_PROOF = "BEFORE_PROOF"
    AFTER_PROOF = "AFTER_PROOF"
    PART_PROOF = "PART_PROOF"
    INVOICE = "INVOICE"
    ASSET_LABEL = "ASSET_LABEL"


class RepairCategory(StrEnum):
    """Same values as core-api's AssetCategory."""

    AC = "AC"
    GEYSER = "GEYSER"
    ELECTRICAL_DB = "ELECTRICAL_DB"
    PLUMBING = "PLUMBING"
    RO = "RO"
    OTHER = "OTHER"


class NotificationChannel(StrEnum):
    WHATSAPP_SIMULATED = "WHATSAPP_SIMULATED"
    SMS_SIMULATED = "SMS_SIMULATED"


class NotificationStatus(StrEnum):
    QUEUED = "QUEUED"
    SENT = "SENT"
    FAILED = "FAILED"


# User, home and asset IDs refer to the core schema, so there are no foreign keys.


class MediaObject(Base):
    """Recorded when an upload URL is issued; the upload itself may never happen."""

    __tablename__ = "media_objects"
    __table_args__ = (
        CheckConstraint("size_bytes > 0", name="size_positive"),
        CheckConstraint("num_nonnulls(uploaded_by_id, job_id) = 1", name="one_uploader"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    object_key: Mapped[str] = mapped_column(String(256), unique=True)
    # A signed-in user, or else the job whose magic link was used.
    uploaded_by_id: Mapped[UUID | None] = mapped_column(index=True)
    job_id: Mapped[UUID | None] = mapped_column(index=True)
    content_type: Mapped[str] = mapped_column(String(64))
    size_bytes: Mapped[int]
    purpose: Mapped[MediaPurpose] = mapped_column(enum_type(MediaPurpose, "purpose"))
    created_at: Mapped[datetime] = mapped_column(default=utcnow)


class AIDiagnosis(Base):
    __tablename__ = "diagnoses"
    __table_args__ = (
        CheckConstraint("confidence_score BETWEEN 0 AND 1", name="confidence_range"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    home_id: Mapped[UUID] = mapped_column(index=True)
    asset_id: Mapped[UUID | None]
    user_id: Mapped[UUID] = mapped_column(index=True)
    category: Mapped[RepairCategory] = mapped_column(enum_type(RepairCategory, "category"))
    user_description: Mapped[str] = mapped_column(Text)
    photo_keys: Mapped[list[str]] = mapped_column(JSONB)
    result_json: Mapped[dict[str, Any]] = mapped_column(JSONB)
    confidence_score: Mapped[float] = mapped_column(Float)
    model_used: Mapped[str] = mapped_column(String(80))
    created_at: Mapped[datetime] = mapped_column(default=utcnow)


class NotificationLog(Base):
    __tablename__ = "notification_logs"

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    # Identifies the message, so that a repeated event does not send it twice.
    dedupe_key: Mapped[str] = mapped_column(String(120), unique=True)
    recipient_id: Mapped[UUID] = mapped_column(index=True)
    recipient_phone: Mapped[str] = mapped_column(EncryptedText("notification_logs.recipient_phone"))
    channel: Mapped[NotificationChannel] = mapped_column(enum_type(NotificationChannel, "channel"))
    template_name: Mapped[str] = mapped_column(String(80))
    # Holds names, and links that open something.
    payload_json: Mapped[dict[str, Any]] = mapped_column(
        EncryptedJson("notification_logs.payload_json")
    )
    status: Mapped[NotificationStatus] = mapped_column(
        enum_type(NotificationStatus, "status"), default=NotificationStatus.QUEUED
    )
    provider_message_id: Mapped[str | None] = mapped_column(String(128))
    # When the recipient saw it in the app.
    read_at: Mapped[datetime | None]
    created_at: Mapped[datetime] = mapped_column(default=utcnow)
