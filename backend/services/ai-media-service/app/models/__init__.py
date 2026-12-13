"""Importing this package registers every table on Base.metadata."""

from app.models.ai import (
    AIDiagnosis,
    MediaObject,
    MediaPurpose,
    NotificationChannel,
    NotificationLog,
    NotificationStatus,
    RepairCategory,
)
from app.models.base import Base
from app.models.quote import QuoteFilePurpose, QuoteUpload, QuoteUploadStatus

__all__ = [
    "AIDiagnosis", "Base", "MediaObject", "MediaPurpose", "NotificationChannel",
    "NotificationLog", "NotificationStatus", "QuoteFilePurpose", "QuoteUpload",
    "QuoteUploadStatus", "RepairCategory",
]
