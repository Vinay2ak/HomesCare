from datetime import datetime
from typing import Annotated, Any, Literal, Self
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

from app.models import (
    AIDiagnosis,
    MediaPurpose,
    NotificationChannel,
    NotificationStatus,
    QuoteFilePurpose,
    QuoteUploadStatus,
    RepairCategory,
)
from app.services.clips import FORMATS as CLIP_TYPES
from app.services.storage import MAX_UPLOAD_BYTES
from app.services.vision_schemas import (
    AssetLabelResult,
    CostRange,
    DiagnosisResult,
    InvoiceResult,
)

COST_DISCLAIMER = (
    "Indicative range only, not a quote. The final price depends on an on-site inspection."
)

ContentType = Literal["image/jpeg", "image/png", "image/webp", "video/mp4", "application/pdf"]
ObjectKey = Annotated[
    str, StringConstraints(max_length=256, pattern=r"^[A-Za-z0-9_-]+([/.][A-Za-z0-9_-]+)*$")
]
# Postgres text cannot hold NUL.
Description = Annotated[
    str,
    StringConstraints(strip_whitespace=True, min_length=3, max_length=2000, pattern=r"^[^\x00]*$"),
]


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid")


class PresignUpload(Input):
    purpose: MediaPurpose
    content_type: ContentType
    size_bytes: int = Field(gt=0, le=MAX_UPLOAD_BYTES)


class WorkerPresignUpload(PresignUpload):
    purpose: Literal[
        MediaPurpose.BEFORE_PROOF,
        MediaPurpose.AFTER_PROOF,
        MediaPurpose.PART_PROOF,
        MediaPurpose.INVOICE,
    ]


class PresignUploadOut(BaseModel):
    """PUT the file to `upload_url` with exactly the declared Content-Type and size."""

    upload_url: str
    object_key: str
    expires_in: int


class PresignDownload(Input):
    object_keys: list[ObjectKey] = Field(min_length=1, max_length=50)


class DownloadUrl(BaseModel):
    object_key: str
    download_url: str


class PresignDownloadOut(BaseModel):
    downloads: list[DownloadUrl]
    expires_in: int


MAX_QUOTE_PHOTO_BYTES = 10 * 1024 * 1024
MAX_CLIP_BYTES = 30 * 1024 * 1024


class CaptureCodeOut(BaseModel):
    code: str


class QuoteUploadCreate(Input):
    purpose: QuoteFilePurpose
    content_type: Literal[
        "image/jpeg", "image/png", "image/webp", "video/mp4", "video/quicktime", "video/webm"
    ]
    size_bytes: int = Field(gt=0, le=MAX_CLIP_BYTES)
    capture_code: Annotated[str, StringConstraints(pattern=r"^[0-9]{4}$")] | None = None

    @model_validator(mode="after")
    def _check_type(self) -> Self:
        is_clip = self.purpose is QuoteFilePurpose.FAULT_CLIP
        if is_clip != (self.content_type in CLIP_TYPES):
            raise ValueError("content_type does not match purpose")
        if not is_clip and self.size_bytes > MAX_QUOTE_PHOTO_BYTES:
            raise ValueError("A photo can be at most 10 MB")
        return self


class UploadPart(BaseModel):
    number: int
    upload_url: str


class QuoteUploadTicket(BaseModel):
    """PUT each missing part, `part_bytes` of the file (the last is shorter), then complete."""

    id: UUID
    status: QuoteUploadStatus
    part_bytes: int
    missing_parts: list[UploadPart]


class QuoteUploadOut(BaseModel):
    id: UUID
    purpose: QuoteFilePurpose
    status: QuoteUploadStatus
    error_code: str | None
    is_live: bool
    thumb_url: str | None


class QuoteFileUrls(BaseModel):
    id: UUID
    url: str
    thumb_url: str


class QuoteFilesOut(BaseModel):
    files: list[QuoteFileUrls]
    expires_in: int


class DiagnoseRequest(Input):
    home_id: UUID
    asset_id: UUID | None = None
    category: RepairCategory
    description: Description
    photo_keys: list[ObjectKey] = Field(min_length=1, max_length=5)


class ExtractRequest(Input):
    object_key: ObjectKey


class CostBand(CostRange):
    disclaimer: str


class DiagnosisOut(DiagnosisResult):
    diagnosis_id: UUID
    estimated_cost_band_inr: CostBand
    home_id: UUID
    asset_id: UUID | None
    category: RepairCategory
    user_description: str
    photo_keys: list[str]
    model_used: str
    created_at: datetime

    @classmethod
    def from_record(cls, record: AIDiagnosis) -> "DiagnosisOut":
        band = {**record.result_json["estimated_cost_band_inr"], "disclaimer": COST_DISCLAIMER}
        return cls.model_validate(
            {
                **record.result_json,
                "estimated_cost_band_inr": band,
                "diagnosis_id": record.id,
                "home_id": record.home_id,
                "asset_id": record.asset_id,
                "category": record.category,
                "user_description": record.user_description,
                "photo_keys": record.photo_keys,
                "model_used": record.model_used,
                "created_at": record.created_at,
            }
        )


class InvoiceOut(InvoiceResult):
    model_used: str


class AssetLabelOut(AssetLabelResult):
    model_used: str


class NotificationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    recipient_id: UUID
    recipient_phone: str
    channel: NotificationChannel
    template_name: str
    payload_json: dict[str, Any]
    status: NotificationStatus
    provider_message_id: str | None
    read_at: datetime | None
    created_at: datetime


class NotificationPage(BaseModel):
    items: list[NotificationOut]
    unread: int = Field(description="How many of your own messages you have not seen")
    total: int
    limit: int
    offset: int
