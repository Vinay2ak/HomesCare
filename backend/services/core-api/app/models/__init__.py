"""Importing this package registers every table on Base.metadata."""

from app.models.base import Base
from app.models.home import AcType, Asset, AssetCategory, AssetHealth, Home, Room
from app.models.job import Job, JobProof, JobSource, JobStatus, Warranty, WarrantyStatus
from app.models.payment import (
    HomePlan,
    Payment,
    PaymentKind,
    PaymentProvider,
    PaymentStatus,
    WebhookEvent,
)
from app.models.price import PricePoint, PriceSource, PriceStatus
from app.models.privacy import (
    AuditAction,
    AuditEvent,
    Consent,
    ConsentKind,
    Erasure,
    Language,
)
from app.models.quote import (
    AGREED,
    QuoteCheck,
    QuoteEvent,
    QuoteEventType,
    QuoteFile,
    QuoteFilePurpose,
    QuoteItem,
    QuoteLine,
    QuoteOutcome,
    QuoteStatus,
    QuoteVerdict,
    Verdict,
    VerdictSource,
)
from app.models.user import STAFF_ROLES, User, WorkerProfile

__all__ = [
    "AGREED", "STAFF_ROLES", "AcType", "Asset", "AssetCategory", "AssetHealth", "AuditAction",
    "AuditEvent", "Base", "Consent", "ConsentKind", "Erasure", "Home", "HomePlan", "Job",
    "JobProof", "JobSource", "JobStatus", "Language", "Payment", "PaymentKind", "PaymentProvider",
    "PaymentStatus", "PricePoint", "PriceSource", "PriceStatus", "QuoteCheck", "QuoteEvent",
    "QuoteEventType", "QuoteFile", "QuoteFilePurpose", "QuoteItem", "QuoteLine", "QuoteOutcome",
    "QuoteStatus", "QuoteVerdict", "Room", "User", "Verdict", "VerdictSource", "Warranty",
    "WarrantyStatus", "WebhookEvent", "WorkerProfile",
]
