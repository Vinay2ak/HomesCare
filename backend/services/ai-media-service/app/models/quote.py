from datetime import datetime
from enum import StrEnum
from uuid import UUID, uuid4

from sqlalchemy import CheckConstraint, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base
from homecare_shared.db import enum_type, utcnow


class QuoteFilePurpose(StrEnum):
    """Same values as in core-api."""

    QUOTE_PHOTO = "QUOTE_PHOTO"
    GAUGE_PHOTO = "GAUGE_PHOTO"
    FAULT_CLIP = "FAULT_CLIP"


class QuoteUploadStatus(StrEnum):
    UPLOADING = "UPLOADING"
    PROCESSING = "PROCESSING"
    READY = "READY"
    FAILED = "FAILED"
    REMOVED = "REMOVED"


class QuoteUpload(Base):
    """One photo or clip added through a quote link.

    The original goes to `raw_key`. The worker makes a clean copy from it, at
    `object_key`, and deletes the original, which may contain a location.
    """

    __tablename__ = "quote_uploads"
    __table_args__ = (CheckConstraint("size_bytes > 0", name="size_positive"),)

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    # Refers to the core schema, so there is no foreign key.
    quote_check_id: Mapped[UUID] = mapped_column(index=True)
    purpose: Mapped[QuoteFilePurpose] = mapped_column(enum_type(QuoteFilePurpose, "purpose"))
    content_type: Mapped[str] = mapped_column(String(64))
    size_bytes: Mapped[int]
    # Null for a gallery file.
    capture_code: Mapped[str | None] = mapped_column(String(4))
    status: Mapped[QuoteUploadStatus] = mapped_column(
        enum_type(QuoteUploadStatus, "status"), default=QuoteUploadStatus.UPLOADING
    )
    error_code: Mapped[str | None] = mapped_column(String(40))
    storage_upload_id: Mapped[str] = mapped_column(Text)
    # Null once deleted.
    raw_key: Mapped[str | None] = mapped_column(String(256))
    object_key: Mapped[str | None] = mapped_column(String(256))
    thumb_key: Mapped[str | None] = mapped_column(String(256))
    # Of the clean copy.
    sha256: Mapped[str | None] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(default=utcnow)

    @property
    def is_live(self) -> bool:
        return self.capture_code is not None
