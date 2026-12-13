from datetime import datetime
from enum import StrEnum
from uuid import UUID, uuid4

from sqlalchemy import CheckConstraint, ForeignKey, String, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base
from app.models.home import AssetCategory
from app.tokens import new_secret_token
from homecare_shared.crypto import EncryptedText
from homecare_shared.db import enum_type, utcnow


class JobSource(StrEnum):
    PLATFORM_BOOKED = "PLATFORM_BOOKED"
    EXTERNAL_LOCAL_WORKER = "EXTERNAL_LOCAL_WORKER"


class JobStatus(StrEnum):
    OPEN = "OPEN"
    ASSIGNED = "ASSIGNED"
    IN_PROGRESS = "IN_PROGRESS"
    PROOF_SUBMITTED = "PROOF_SUBMITTED"
    APPROVED = "APPROVED"
    COMPLETED = "COMPLETED"
    DISPUTED = "DISPUTED"
    CANCELLED = "CANCELLED"


class WarrantyStatus(StrEnum):
    ACTIVE = "ACTIVE"
    CLAIMED = "CLAIMED"
    EXPIRED = "EXPIRED"


class Job(Base):
    __tablename__ = "jobs"
    __table_args__ = (
        CheckConstraint(
            "estimated_min_inr >= 0 AND estimated_max_inr >= estimated_min_inr",
            name="estimate_range",
        ),
        CheckConstraint("final_amount_inr > 0", name="final_amount_positive"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    home_id: Mapped[UUID] = mapped_column(ForeignKey("homes.id"), index=True)
    asset_id: Mapped[UUID | None] = mapped_column(ForeignKey("assets.id"), index=True)
    created_by_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    worker_id: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"), index=True)
    job_source: Mapped[JobSource] = mapped_column(enum_type(JobSource, "job_source"))
    category: Mapped[AssetCategory] = mapped_column(enum_type(AssetCategory, "category"))
    title: Mapped[str] = mapped_column(String(160))
    description: Mapped[str] = mapped_column(Text)
    # Refers to the ai schema, so there is no foreign key.
    ai_diagnosis_id: Mapped[UUID | None]
    estimated_min_inr: Mapped[int]
    estimated_max_inr: Mapped[int]
    final_amount_inr: Mapped[int | None]
    status: Mapped[JobStatus] = mapped_column(
        enum_type(JobStatus, "status"), default=JobStatus.OPEN
    )
    worker_magic_token: Mapped[str] = mapped_column(
        String(64), unique=True, default=new_secret_token
    )
    created_at: Mapped[datetime] = mapped_column(default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(default=utcnow, onupdate=utcnow)

    proof: Mapped["JobProof | None"] = relationship(lazy="raise")
    warranty: Mapped["Warranty | None"] = relationship(lazy="raise")


class JobProof(Base):
    __tablename__ = "job_proofs"

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    job_id: Mapped[UUID] = mapped_column(ForeignKey("jobs.id"), unique=True)
    submitted_by_worker_id: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"))
    external_worker_name: Mapped[str | None] = mapped_column(
        EncryptedText("job_proofs.external_worker_name")
    )
    external_worker_phone: Mapped[str | None] = mapped_column(
        EncryptedText("job_proofs.external_worker_phone")
    )
    before_photo_keys: Mapped[list[str]] = mapped_column(JSONB)
    part_photo_keys: Mapped[list[str]] = mapped_column(JSONB)
    after_photo_keys: Mapped[list[str]] = mapped_column(JSONB)
    invoice_photo_key: Mapped[str | None] = mapped_column(String(256))
    notes: Mapped[str | None] = mapped_column(Text)
    submitted_at: Mapped[datetime] = mapped_column(default=utcnow)
    approved_at: Mapped[datetime | None]
    approved_by_id: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"))


class Warranty(Base):
    __tablename__ = "warranties"
    __table_args__ = (
        CheckConstraint("duration_days IN (30, 60, 90)", name="duration_days_allowed"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    job_id: Mapped[UUID] = mapped_column(ForeignKey("jobs.id"), unique=True)
    home_id: Mapped[UUID] = mapped_column(ForeignKey("homes.id"), index=True)
    asset_id: Mapped[UUID | None] = mapped_column(ForeignKey("assets.id"))
    worker_id: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"))
    duration_days: Mapped[int]
    starts_at: Mapped[datetime]
    expires_at: Mapped[datetime]
    status: Mapped[WarrantyStatus] = mapped_column(
        enum_type(WarrantyStatus, "status"), default=WarrantyStatus.ACTIVE
    )
    certificate_code: Mapped[str] = mapped_column(String(16), unique=True)

    @property
    def effective_status(self) -> WarrantyStatus:
        """Nothing rewrites rows at expiry, so a lapsed ACTIVE row reads as EXPIRED."""
        if self.status is WarrantyStatus.ACTIVE and self.expires_at <= utcnow():
            return WarrantyStatus.EXPIRED
        return self.status
