from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import MediaObject
from app.services.documents import Document, prepare_document
from app.services.storage import StorageService
from homecare_shared.exceptions import AppError, NotFoundError

IMAGE_TYPES = frozenset({"image/jpeg", "image/png", "image/webp"})


async def find_media(
    session: AsyncSession, keys: list[str], uploaded_by: UUID | None = None
) -> list[MediaObject]:
    """Return records in the order of `keys`, or 404 naming the ones not found."""
    query = select(MediaObject).where(MediaObject.object_key.in_(keys))
    if uploaded_by:
        query = query.where(MediaObject.uploaded_by_id == uploaded_by)
    found = {media.object_key: media for media in await session.scalars(query)}
    if missing := [key for key in keys if key not in found]:
        raise NotFoundError("File not found", details={"object_keys": missing})
    return [found[key] for key in keys]


async def load_document(
    storage: StorageService, media: MediaObject, allowed_types: frozenset[str]
) -> Document:
    if media.content_type not in allowed_types:
        raise AppError(
            "This file type is not supported here",
            status_code=422,
            error_code="UNSUPPORTED_MEDIA",
            details={"object_key": media.object_key, "allowed": sorted(allowed_types)},
        )
    return await prepare_document(await storage.download(media.object_key), media.content_type)
