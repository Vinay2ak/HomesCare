from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Path, Request
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.deps import AuthUser, Session, Storage
from app.models import MediaObject
from app.schemas import (
    DownloadUrl,
    PresignDownload,
    PresignDownloadOut,
    PresignUpload,
    PresignUploadOut,
    WorkerPresignUpload,
)
from app.services.core_client import resolve_worker_link
from app.services.media import find_media
from app.services.storage import (
    DOWNLOAD_URL_SECONDS,
    UPLOAD_URL_SECONDS,
    StorageService,
    build_object_key,
)
from homecare_shared.exceptions import AppError

router = APIRouter(prefix="/media", tags=["media"])


# Proof takes at most 31 files, which leaves room for retaken photos.
MAX_UPLOADS_PER_JOB = 60


async def _presign(
    session: AsyncSession,
    storage: StorageService,
    body: PresignUpload,
    *,
    user_id: UUID | None = None,
    job_id: UUID | None = None,
) -> PresignUploadOut:
    owner_id = user_id or job_id
    assert owner_id is not None
    key = build_object_key(body.purpose, owner_id, body.content_type)
    session.add(
        MediaObject(
            object_key=key,
            uploaded_by_id=user_id,
            job_id=job_id,
            content_type=body.content_type,
            size_bytes=body.size_bytes,
            purpose=body.purpose,
        )
    )
    await session.commit()
    return PresignUploadOut(
        upload_url=storage.presign_upload(key, body.content_type, body.size_bytes),
        object_key=key,
        expires_in=UPLOAD_URL_SECONDS,
    )


@router.post("/presign-upload", status_code=201)
async def presign_upload(
    body: PresignUpload, user: AuthUser, session: Session, storage: Storage
) -> PresignUploadOut:
    return await _presign(session, storage, body, user_id=user.user_id)


@router.post("/worker-link/{worker_magic_token}/presign-upload", status_code=201)
async def presign_worker_upload(
    worker_magic_token: Annotated[str, Path(pattern=r"^[A-Za-z0-9_-]{1,64}$")],
    body: WorkerPresignUpload,
    request: Request,
    session: Session,
    storage: Storage,
) -> PresignUploadOut:
    """No login: the link's token allows proof uploads for its own job."""
    job_id = await resolve_worker_link(request.app.state.core_client, worker_magic_token)
    count = await session.scalar(
        select(func.count()).select_from(MediaObject).where(MediaObject.job_id == job_id)
    )
    if (count or 0) >= MAX_UPLOADS_PER_JOB:
        raise AppError(
            "Too many files for this job", status_code=429, error_code="UPLOAD_LIMIT_REACHED"
        )
    return await _presign(session, storage, body, job_id=job_id)


@router.post("/presign-download")
async def presign_download(
    body: PresignDownload, user: AuthUser, session: Session, storage: Storage
) -> PresignDownloadOut:
    """For any signed-in user who knows the key.

    Homeowners, workers and admins view each other's proof and evidence. Keys
    contain a random UUID, and core-api and escrow-service show them only to
    the people involved, so knowing a key is what grants access.
    """
    await find_media(session, body.object_keys)
    return PresignDownloadOut(
        downloads=[
            DownloadUrl(object_key=key, download_url=storage.presign_download(key))
            for key in body.object_keys
        ],
        expires_in=DOWNLOAD_URL_SECONDS,
    )
