from datetime import datetime
from typing import Annotated, Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from app.models import (
    AIDiagnosis,
    MediaPurpose,
    NotificationChannel,
    NotificationStatus,
    RepairCategory,
)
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
    created_at: datetime


class NotificationPage(BaseModel):
    items: list[NotificationOut]
    total: int
    limit: int
    offset: int
