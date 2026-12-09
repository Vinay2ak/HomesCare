from datetime import date, datetime
from enum import StrEnum
from typing import Annotated, Literal, Self
from uuid import UUID

from fastapi import Path
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, StringConstraints, model_validator

from app.models import AssetCategory, AssetHealth, JobSource, JobStatus, WarrantyStatus

MAX_AMOUNT_INR = 10_000_000


def _text(max_length: int) -> StringConstraints:
    # Postgres text cannot hold NUL.
    return StringConstraints(
        strip_whitespace=True, min_length=1, max_length=max_length, pattern=r"^[^\x00]*$"
    )


Str20 = Annotated[str, _text(20)]
Str40 = Annotated[str, _text(40)]
Str80 = Annotated[str, _text(80)]
Str120 = Annotated[str, _text(120)]
Str160 = Annotated[str, _text(160)]
Str300 = Annotated[str, _text(300)]
LongText = Annotated[str, _text(4000)]
Phone = Annotated[str, StringConstraints(pattern=r"^\+?[0-9]{10,15}$")]
PhotoKey = Annotated[
    str, StringConstraints(max_length=256, pattern=r"^[A-Za-z0-9_-]+([/.][A-Za-z0-9_-]+)*$")
]
TokenPath = Annotated[str, Path(pattern=r"^[A-Za-z0-9_-]{1,64}$")]


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Output(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class Page[T](BaseModel):
    items: list[T]
    total: int
    limit: int
    offset: int


# --- Homes -----------------------------------------------------------------


class HomeCreate(Input):
    nickname: Str80
    address_line: Str300
    city: Str80
    society_name: Str120 | None = None
    flat_number: Str40 | None = None


class RoomCreate(Input):
    name: Str80
    floor: Str20 | None = None


class AssetCreate(Input):
    category: AssetCategory
    room_id: UUID | None = None
    brand: Str80 | None = None
    model_number: Str80 | None = None
    serial_number: Str80 | None = None
    purchase_date: date | None = None
    warranty_expiry: date | None = None
    health_status: AssetHealth = AssetHealth.HEALTHY
    last_serviced_at: AwareDatetime | None = None


class AssetUpdate(Input):
    """Omitted fields are unchanged; null clears a nullable field."""

    # Not nullable, so null is rejected. The defaults are never applied.
    category: AssetCategory = AssetCategory.OTHER
    health_status: AssetHealth = AssetHealth.HEALTHY
    room_id: UUID | None = None
    brand: Str80 | None = None
    model_number: Str80 | None = None
    serial_number: Str80 | None = None
    purchase_date: date | None = None
    warranty_expiry: date | None = None
    last_serviced_at: AwareDatetime | None = None


class RoomOut(Output):
    id: UUID
    home_id: UUID
    name: str
    floor: str | None


class AssetOut(Output):
    id: UUID
    home_id: UUID
    room_id: UUID | None
    category: AssetCategory
    brand: str | None
    model_number: str | None
    serial_number: str | None
    purchase_date: date | None
    warranty_expiry: date | None
    qr_code_token: str
    health_status: AssetHealth
    last_serviced_at: datetime | None


class HomeOut(Output):
    id: UUID
    owner_id: UUID
    nickname: str
    address_line: str
    city: str
    society_name: str | None
    flat_number: str | None
    home_health_score: int
    public_passport_slug: str
    created_at: datetime


class HomeDetail(HomeOut):
    rooms: list[RoomOut]
    assets: list[AssetOut]


class HomeSummary(BaseModel):
    home_health_score: int
    active_warranty_count: int
    verified_repair_count: int
    total_spend_inr: int = Field(description="Final amounts of approved and completed jobs")


# The passport is readable by anyone with the link: no IDs, address, serial
# numbers, QR tokens or people.


class PassportRoom(Output):
    name: str
    floor: str | None


class PassportAsset(Output):
    category: AssetCategory
    room_name: str | None
    brand: str | None
    model_number: str | None
    health_status: AssetHealth
    warranty_expiry: date | None
    last_serviced_at: datetime | None


class PassportWarranty(Output):
    certificate_code: str
    job_title: str
    category: AssetCategory
    duration_days: int
    starts_at: datetime
    expires_at: datetime


class PassportOut(Output):
    nickname: str
    city: str
    home_health_score: int
    rooms: list[PassportRoom]
    assets: list[PassportAsset]
    verified_repair_count: int
    active_warranties: list[PassportWarranty]


class TimelineEventType(StrEnum):
    JOB_CREATED = "JOB_CREATED"
    PROOF_SUBMITTED = "PROOF_SUBMITTED"
    WARRANTY_ISSUED = "WARRANTY_ISSUED"


class TimelineEntry(Output):
    event_type: TimelineEventType
    occurred_at: datetime
    entity_id: UUID
    job_id: UUID
    asset_id: UUID | None
    title: str
    category: AssetCategory
    job_source: JobSource
    final_amount_inr: int | None
    status: str = Field(description="The warranty's for WARRANTY_ISSUED, otherwise the job's")
    certificate_code: str | None = Field(description="Only for WARRANTY_ISSUED")


# --- Jobs ------------------------------------------------------------------


class JobCreate(Input):
    home_id: UUID
    asset_id: UUID | None = None
    job_source: JobSource
    category: AssetCategory
    title: Str160
    description: LongText
    ai_diagnosis_id: UUID | None = None
    estimated_min_inr: int = Field(default=0, ge=0, le=MAX_AMOUNT_INR)
    estimated_max_inr: int = Field(default=0, ge=0, le=MAX_AMOUNT_INR)

    @model_validator(mode="after")
    def _check_range(self) -> Self:
        if self.estimated_max_inr < self.estimated_min_inr:
            raise ValueError("estimated_max_inr must not be below estimated_min_inr")
        return self


class JobAssign(Input):
    worker_id: UUID


class JobApprove(Input):
    warranty_days: Literal[30, 60, 90] = 30


class ProofSubmit(Input):
    before_photo_keys: list[PhotoKey] = Field(min_length=1, max_length=10)
    part_photo_keys: list[PhotoKey] = Field(default=[], max_length=10)
    after_photo_keys: list[PhotoKey] = Field(min_length=1, max_length=10)
    invoice_photo_key: PhotoKey | None = None
    final_amount_inr: int = Field(gt=0, le=MAX_AMOUNT_INR)
    notes: LongText | None = None
    external_worker_name: Str120 | None = None
    external_worker_phone: Phone | None = None


class ProofOut(Output):
    id: UUID
    submitted_by_worker_id: UUID | None
    external_worker_name: str | None
    external_worker_phone: str | None
    before_photo_keys: list[str]
    part_photo_keys: list[str]
    after_photo_keys: list[str]
    invoice_photo_key: str | None
    notes: str | None
    submitted_at: datetime
    approved_at: datetime | None
    approved_by_id: UUID | None


class WarrantyOut(Output):
    id: UUID
    job_id: UUID
    home_id: UUID
    asset_id: UUID | None
    worker_id: UUID | None
    duration_days: int
    starts_at: datetime
    expires_at: datetime
    status: WarrantyStatus = Field(validation_alias="effective_status")
    certificate_code: str


class HomeWarrantyOut(WarrantyOut):
    job_title: str
    category: AssetCategory


class JobOut(Output):
    id: UUID
    home_id: UUID
    asset_id: UUID | None
    created_by_id: UUID
    worker_id: UUID | None
    job_source: JobSource
    category: AssetCategory
    title: str
    description: str
    ai_diagnosis_id: UUID | None
    estimated_min_inr: int
    estimated_max_inr: int
    final_amount_inr: int | None
    status: JobStatus
    worker_magic_token: str
    created_at: datetime
    updated_at: datetime


class JobDetail(JobOut):
    proof: ProofOut | None
    warranty: WarrantyOut | None


class JobApproveOut(BaseModel):
    job: JobDetail
    escrow_release_requested: bool


class WorkerJobCard(Output):
    """All that a magic-link holder sees."""

    title: str
    description: str
    category: AssetCategory
    job_source: JobSource
    status: JobStatus
    home_nickname: str
    society_name: str | None
    # Enough to find the door with the society. The street address is never included.
    flat_number: str | None
    city: str
    asset_brand: str | None
    asset_model_number: str | None
    can_submit_proof: bool


class InternalJobOut(Output):
    id: UUID
    home_id: UUID
    homeowner_id: UUID
    worker_id: UUID | None
    job_source: JobSource
    status: JobStatus
    estimated_min_inr: int
    estimated_max_inr: int
    final_amount_inr: int | None


class Contact(Output):
    id: UUID
    phone: str
    full_name: str | None


class JobNotificationContext(BaseModel):
    job_id: UUID
    job_title: str
    job_status: JobStatus
    home_nickname: str
    worker_magic_token: str
    homeowner: Contact
    worker: Contact | None
    warranty: WarrantyOut | None


class ExpiringWarranty(BaseModel):
    warranty_id: UUID
    certificate_code: str
    expires_at: datetime
    job_title: str
    home_nickname: str
    homeowner: Contact


# --- Login and workers -------------------------------------------------------

LoginPhone = Annotated[
    str,
    StringConstraints(pattern=r"^\+[1-9][0-9]{9,14}$"),
    Field(description="E.164, for example +919876543210"),
]
Role = Literal["homeowner", "tenant", "technician", "admin"]


class OtpRequest(Input):
    phone: LoginPhone


class OtpRequestOut(BaseModel):
    expires_in: int
    dev_otp: str | None = Field(description="The code itself, in development only")


class OtpVerify(Input):
    phone: LoginPhone
    otp: Annotated[str, StringConstraints(pattern=r"^[0-9]{6}$")]
    role: Literal["homeowner", "tenant", "technician"] = "homeowner"
    full_name: Str120 | None = None


class UserOut(Output):
    id: UUID
    phone: str
    role: Role
    full_name: str | None
    created_at: datetime


class TokenOut(BaseModel):
    access_token: str
    token_type: Literal["bearer"] = "bearer"
    expires_in: int
    is_new_user: bool
    user: UserOut


class WorkerOut(Output):
    id: UUID
    full_name: str | None
    skills: list[AssetCategory]
    is_verified: bool
    rating_average: float | None
    rating_count: int
    completed_jobs_count: int


class ProofSubmitOut(BaseModel):
    status: JobStatus


class WorkerLinkLookup(Input):
    """In the body, not the path, because HTTP clients log URLs."""

    worker_magic_token: Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{1,64}$")]


class WorkerLinkOut(BaseModel):
    job_id: UUID
    can_submit_proof: bool
