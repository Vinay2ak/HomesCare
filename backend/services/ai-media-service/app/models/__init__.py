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

__all__ = [
    "AIDiagnosis", "Base", "MediaObject", "MediaPurpose", "NotificationChannel",
    "NotificationLog", "NotificationStatus", "RepairCategory",
]
