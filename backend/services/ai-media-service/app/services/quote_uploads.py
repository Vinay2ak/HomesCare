"""Files added through a quote link: from the first piece to the clean copy."""

import asyncio
import hashlib
import logging
import tempfile
from datetime import timedelta
from io import BytesIO
from pathlib import Path
from uuid import UUID, uuid4

import httpx
from PIL import Image
from sqlalchemy import and_, or_, select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.models import QuoteFilePurpose, QuoteUpload, QuoteUploadStatus
from app.services.clips import clean_clip, clip_thumbnail
from app.services.core_client import register_quote_file
from app.services.documents import prepare_document
from app.services.storage import StorageService
from homecare_shared.db import utcnow
from homecare_shared.exceptions import AppError

THUMBNAIL_SIDE = 480
# Links last 48 hours, so nobody can still finish an upload that is older.
ABANDONED_AFTER = timedelta(days=3)
# Time for the request or task that deletes a file itself.
GRACE = timedelta(minutes=15)

logger = logging.getLogger(__name__)


async def delete_unneeded(storage: StorageService, upload: QuoteUpload) -> None:
    """The original always; the clean copy too, unless it is the one in use."""
    keys = [upload.raw_key]
    if upload.status is not QuoteUploadStatus.READY:
        keys += [upload.object_key, upload.thumb_key]
        upload.object_key = upload.thumb_key = None
    upload.raw_key = None
    await storage.delete([key for key in keys if key])


async def _make_copies(
    storage: StorageService, upload: QuoteUpload, folder: Path
) -> tuple[Path, Path, str]:
    """Return the clean copy, its thumbnail, and the copy's type."""
    assert upload.raw_key is not None
    source, copy, thumb = folder / "raw", folder / "copy", folder / "thumb.jpg"
    await storage.download_to(upload.raw_key, source)
    if upload.purpose is QuoteFilePurpose.FAULT_CLIP:
        await clean_clip(source, upload.content_type, copy)
        await clip_thumbnail(copy, thumb)
        return copy, thumb, "video/mp4"

    document = await prepare_document(source.read_bytes(), upload.content_type)
    copy.write_bytes(document.data)

    def shrink() -> None:
        with Image.open(BytesIO(document.data)) as photo:
            photo.thumbnail((THUMBNAIL_SIDE, THUMBNAIL_SIDE))
            photo.save(thumb, "JPEG", quality=80)

    await asyncio.to_thread(shrink)
    return copy, thumb, document.mime_type


async def process_upload(
    engine: AsyncEngine, storage: StorageService, core_client: httpx.AsyncClient, upload_id: UUID
) -> None:
    """Safe to repeat: each step gives the same result again."""
    async with AsyncSession(engine, expire_on_commit=False) as session:
        upload = await session.get(QuoteUpload, upload_id)
        await session.commit()  # Returns the connection before the slow part.
        if upload is None or upload.status is not QuoteUploadStatus.PROCESSING:
            return
        try:
            with tempfile.TemporaryDirectory() as folder:
                copy, thumb, mime_type = await _make_copies(storage, upload, Path(folder))
                base = f"quote/{upload.quote_check_id}/{upload.id}"
                object_key = f"{base}/copy.{'mp4' if mime_type == 'video/mp4' else 'jpg'}"
                thumb_key = f"{base}/thumb.jpg"
                sha256 = hashlib.sha256(copy.read_bytes()).hexdigest()
                await storage.upload_from(copy, object_key, mime_type)
                await storage.upload_from(thumb, thumb_key, "image/jpeg")
        except AppError as exc:
            if exc.status_code >= 500:
                raise
            logger.info(
                "quote file refused",
                extra={"upload_id": str(upload_id), "reason": exc.error_code},
            )
            await fail_upload(engine, storage, upload_id, exc.error_code)
            return

        upload = await session.get(
            QuoteUpload, upload_id, with_for_update=True, populate_existing=True
        )
        if upload is None:
            # The family deleted its files in the meantime.
            await storage.delete([object_key, thumb_key])
            return
        upload.object_key, upload.thumb_key, upload.sha256 = object_key, thumb_key, sha256
        if upload.status is QuoteUploadStatus.PROCESSING:
            if await register_quote_file(core_client, upload):
                upload.status = QuoteUploadStatus.READY
                await _remove_earlier(session, storage, upload)
            else:
                upload.status = QuoteUploadStatus.FAILED
                upload.error_code = "UPLOAD_CLOSED"
        await delete_unneeded(storage, upload)
        await session.commit()


async def _remove_earlier(
    session: AsyncSession, storage: StorageService, latest: QuoteUpload
) -> None:
    """core-api keeps one file for each purpose, so the earlier ones are out of use."""
    earlier = await session.scalars(
        select(QuoteUpload).where(
            QuoteUpload.quote_check_id == latest.quote_check_id,
            QuoteUpload.purpose == latest.purpose,
            QuoteUpload.status == QuoteUploadStatus.READY,
            QuoteUpload.id != latest.id,
        )
    )
    for upload in earlier:
        upload.status = QuoteUploadStatus.REMOVED
        await delete_unneeded(storage, upload)


async def fail_upload(
    engine: AsyncEngine, storage: StorageService, upload_id: UUID, error_code: str
) -> None:
    async with AsyncSession(engine, expire_on_commit=False) as session:
        upload = await session.get(QuoteUpload, upload_id, with_for_update=True)
        if upload is None or upload.status is not QuoteUploadStatus.PROCESSING:
            return
        upload.status = QuoteUploadStatus.FAILED
        upload.error_code = error_code
        await session.commit()
        await delete_unneeded(storage, upload)
        await session.commit()


async def clean_up(engine: AsyncEngine, storage: StorageService) -> int:
    """Delete what nothing uses any more, after a crash or an unfinished upload."""
    now = utcnow()
    finished = (QuoteUploadStatus.FAILED, QuoteUploadStatus.REMOVED)
    async with AsyncSession(engine, expire_on_commit=False) as session:
        uploads = list(
            await session.scalars(
                select(QuoteUpload)
                .where(
                    or_(
                        and_(
                            QuoteUpload.created_at < now - GRACE,
                            or_(
                                and_(
                                    QuoteUpload.status == QuoteUploadStatus.READY,
                                    QuoteUpload.raw_key.is_not(None),
                                ),
                                and_(
                                    QuoteUpload.status.in_(finished),
                                    or_(
                                        QuoteUpload.raw_key.is_not(None),
                                        QuoteUpload.object_key.is_not(None),
                                    ),
                                ),
                            ),
                        ),
                        and_(
                            QuoteUpload.status.in_(
                                (QuoteUploadStatus.UPLOADING, QuoteUploadStatus.PROCESSING)
                            ),
                            QuoteUpload.created_at < now - ABANDONED_AFTER,
                        ),
                    )
                )
                .limit(200)
            )
        )
        for upload in uploads:
            if upload.status is QuoteUploadStatus.UPLOADING and upload.raw_key:
                await storage.abort_multipart(upload.raw_key, upload.storage_upload_id)
            if upload.status in (QuoteUploadStatus.UPLOADING, QuoteUploadStatus.PROCESSING):
                upload.status = QuoteUploadStatus.FAILED
                upload.error_code = "ABANDONED"
            await delete_unneeded(storage, upload)
            await session.commit()
    return len(uploads)


def new_raw_key(quote_check_id: UUID, upload_id: UUID) -> str:
    # The random part keeps the original's address unrelated to the copy's.
    return f"quote/{quote_check_id}/{upload_id}/raw-{uuid4().hex}"
