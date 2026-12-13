"""Deletes the files and messages that core-api says nobody may keep."""

from collections.abc import Collection
from datetime import timedelta
from uuid import UUID

from pydantic import BaseModel
from sqlalchemy import delete, or_, select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.models import (
    AIDiagnosis,
    MediaObject,
    NotificationLog,
    QuoteUpload,
    QuoteUploadStatus,
)
from app.services.storage import StorageService
from homecare_shared.db import utcnow

KEEP_MESSAGES = timedelta(days=180)
# Saved after each batch, so that a failure does not start again from the beginning.
BATCH = 50


class Erasure(BaseModel):
    id: UUID
    # Set when a whole account was deleted.
    user_id: UUID | None
    job_ids: list[UUID]
    quote_check_ids: list[UUID]


async def erase(engine: AsyncEngine, storage: StorageService, erasure: Erasure) -> int:
    """Files first, rows after: if storage fails, the rows still say what is left to delete."""
    count = await _erase_quote_files(engine, storage, erasure.quote_check_ids)
    if erasure.user_id:
        count += await _erase_media(engine, storage, erasure.user_id, erasure.job_ids)
        async with AsyncSession(engine) as session:
            await session.execute(
                delete(AIDiagnosis).where(AIDiagnosis.user_id == erasure.user_id)
            )
            await session.execute(
                delete(NotificationLog).where(NotificationLog.recipient_id == erasure.user_id)
            )
            await session.commit()
    return count


async def _erase_quote_files(
    engine: AsyncEngine, storage: StorageService, quote_check_ids: Collection[UUID]
) -> int:
    count = 0
    while True:
        async with AsyncSession(engine) as session:
            uploads = (
                await session.scalars(
                    select(QuoteUpload)
                    .where(QuoteUpload.quote_check_id.in_(quote_check_ids))
                    .limit(BATCH)
                    .with_for_update()
                )
            ).all()
            if not uploads:
                return count
            for upload in uploads:
                if upload.status is QuoteUploadStatus.UPLOADING and upload.raw_key:
                    await storage.abort_multipart(upload.raw_key, upload.storage_upload_id)
            keys = [
                key
                for upload in uploads
                for key in (upload.raw_key, upload.object_key, upload.thumb_key)
                if key
            ]
            if keys:
                await storage.delete(keys)
            for upload in uploads:
                await session.delete(upload)
            await session.commit()
            count += len(uploads)


async def _erase_media(
    engine: AsyncEngine, storage: StorageService, user_id: UUID, job_ids: Collection[UUID]
) -> int:
    count = 0
    while True:
        async with AsyncSession(engine) as session:
            objects = (
                await session.scalars(
                    select(MediaObject)
                    .where(
                        or_(MediaObject.uploaded_by_id == user_id, MediaObject.job_id.in_(job_ids))
                    )
                    .limit(BATCH)
                )
            ).all()
            if not objects:
                return count
            await storage.delete([found.object_key for found in objects])
            for found in objects:
                await session.delete(found)
            await session.commit()
            count += len(objects)


async def forget_old_messages(engine: AsyncEngine) -> int:
    async with AsyncSession(engine) as session:
        gone = await session.scalars(
            delete(NotificationLog)
            .where(NotificationLog.created_at < utcnow() - KEEP_MESSAGES)
            .returning(NotificationLog.id)
        )
        count = len(gone.all())
        await session.commit()
    return count
