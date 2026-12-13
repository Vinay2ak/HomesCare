"""A person's own files, diagnoses and messages, as a copy for them."""

from collections.abc import Sequence
from typing import Any

from fastapi import APIRouter
from sqlalchemy import select

from app.deps import AuthUser, Session, Storage
from app.models import AIDiagnosis, MediaObject, NotificationLog
from app.services.storage import DOWNLOAD_URL_SECONDS

router = APIRouter(prefix="/me", tags=["privacy"])

Row = dict[str, Any]


def _rows(records: Sequence[Any], *fields: str) -> list[Row]:
    return [{field: getattr(record, field) for field in fields} for record in records]


@router.get("/export")
async def export_my_files(
    user: AuthUser, session: Session, storage: Storage
) -> dict[str, list[Row]]:
    """Each file has an address that works for a few minutes. Quote checks have their own."""
    files = await session.scalars(
        select(MediaObject)
        .where(MediaObject.uploaded_by_id == user.user_id)
        .order_by(MediaObject.created_at)
    )
    diagnoses = await session.scalars(
        select(AIDiagnosis)
        .where(AIDiagnosis.user_id == user.user_id)
        .order_by(AIDiagnosis.created_at)
    )
    messages = await session.scalars(
        select(NotificationLog)
        .where(NotificationLog.recipient_id == user.user_id)
        .order_by(NotificationLog.created_at)
    )
    return {
        "files": [
            {
                "purpose": found.purpose,
                "created_at": found.created_at,
                "download_url": storage.presign_download(found.object_key),
                "works_for_seconds": DOWNLOAD_URL_SECONDS,
            }
            for found in files
        ],
        "diagnoses": _rows(
            diagnoses.all(), "id", "home_id", "asset_id", "category", "user_description",
            "result_json", "created_at",
        ),
        "messages": _rows(
            messages.all(), "template_name", "channel", "recipient_phone", "payload_json",
            "status", "read_at", "created_at",
        ),
    }
