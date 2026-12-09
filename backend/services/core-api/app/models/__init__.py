"""Importing this package registers every table on Base.metadata."""

from app.models.base import Base
from app.models.home import Asset, AssetCategory, AssetHealth, Home, Room
from app.models.job import Job, JobProof, JobSource, JobStatus, Warranty, WarrantyStatus
from app.models.user import User, WorkerProfile

__all__ = [
    "Asset", "AssetCategory", "AssetHealth", "Base", "Home", "Job", "JobProof", "JobSource",
    "JobStatus", "Room", "User", "Warranty", "WarrantyStatus", "WorkerProfile",
]
