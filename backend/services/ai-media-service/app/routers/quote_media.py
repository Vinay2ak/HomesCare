"""Photos and clips for quote checks, added by phone through a link without a login.

The phone's key says which check it may add to; core-api knows and checks that.
Files are sent in pieces, so a lost connection costs at most one piece.
"""

import secrets
from typing import Annotated
from uuid import UUID, uuid4

from arq import ArqRedis
from fastapi import APIRouter, Depends, Path, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import distinct_on
from sqlalchemy.ext.asyncio import AsyncSession

from app.deps import AuthUser, Session, Storage
from app.models import QuoteUpload, QuoteUploadStatus
from app.schemas import (
    CaptureCodeOut,
    QuoteFilesOut,
    QuoteFileUrls,
    QuoteUploadCreate,
    QuoteUploadOut,
    QuoteUploadTicket,
    UploadPart,
)
from app.services.core_client import get_quote_file_ids, resolve_quote_upload, unregister_quote_file
from app.services.quote_uploads import delete_unneeded, new_raw_key
from app.services.storage import DOWNLOAD_URL_SECONDS, PART_BYTES, StorageService
from homecare_shared.context import get_request_id
from homecare_shared.exceptions import AppError, ConflictError, NotFoundError

router = APIRouter(prefix="/media", tags=["quote media"])

# Three files are needed, which leaves room for retakes.
MAX_UPLOADS_PER_QUOTE = 30
CAPTURE_CODE_SECONDS = 600

GUEST = "/quote-upload/{device_key}"


async def _quote_check_id(
    device_key: Annotated[str, Path(pattern=r"^[A-Za-z0-9_-]{1,64}$")], request: Request
) -> UUID:
    return await resolve_quote_upload(request.app.state.core_client, device_key)


QuoteCheckId = Annotated[UUID, Depends(_quote_check_id)]


def _code_key(quote_check_id: UUID, code: str) -> str:
    return f"ai:capture-code:{quote_check_id}:{code}"


@router.post(f"{GUEST}/capture-code", status_code=201)
async def create_capture_code(quote_check_id: QuoteCheckId, request: Request) -> CaptureCodeOut:
    """Shown on screen during a capture. An old picture cannot have it."""
    code = f"{secrets.randbelow(10_000):04d}"
    await request.app.state.redis.set(
        _code_key(quote_check_id, code), "1", ex=CAPTURE_CODE_SECONDS
    )
    return CaptureCodeOut(code=code)


@router.get(f"{GUEST}/files")
async def list_quote_uploads(
    quote_check_id: QuoteCheckId, session: Session, storage: Storage
) -> list[QuoteUploadOut]:
    """The latest file for each purpose."""
    uploads = await session.scalars(
        select(QuoteUpload)
        .ext(distinct_on(QuoteUpload.purpose))
        .where(
            QuoteUpload.quote_check_id == quote_check_id,
            QuoteUpload.status != QuoteUploadStatus.REMOVED,
        )
        .order_by(QuoteUpload.purpose, QuoteUpload.created_at.desc())
    )
    return [
        QuoteUploadOut(
            id=upload.id,
            purpose=upload.purpose,
            status=upload.status,
            error_code=upload.error_code,
            is_live=upload.is_live,
            thumb_url=storage.presign_download(upload.thumb_key) if upload.thumb_key else None,
        )
        for upload in uploads
    ]


@router.post(f"{GUEST}/files", status_code=201)
async def start_quote_upload(
    body: QuoteUploadCreate,
    quote_check_id: QuoteCheckId,
    request: Request,
    session: Session,
    storage: Storage,
) -> QuoteUploadTicket:
    count = await session.scalar(
        select(func.count())
        .select_from(QuoteUpload)
        .where(QuoteUpload.quote_check_id == quote_check_id)
    )
    if (count or 0) >= MAX_UPLOADS_PER_QUOTE:
        raise AppError(
            "Too many files for this quote", status_code=429, error_code="UPLOAD_LIMIT_REACHED"
        )
    # A code works once. With a wrong or used one, the file counts as a gallery file.
    is_live = body.capture_code is not None and await request.app.state.redis.delete(
        _code_key(quote_check_id, body.capture_code)
    )
    upload = QuoteUpload(
        id=uuid4(),
        quote_check_id=quote_check_id,
        purpose=body.purpose,
        content_type=body.content_type,
        size_bytes=body.size_bytes,
        capture_code=body.capture_code if is_live else None,
        status=QuoteUploadStatus.UPLOADING,
    )
    upload.raw_key = new_raw_key(quote_check_id, upload.id)
    upload.storage_upload_id = await storage.create_multipart(upload.raw_key, body.content_type)
    session.add(upload)
    await session.commit()
    return _ticket(storage, upload, sent={})


async def _find(
    session: AsyncSession, quote_check_id: UUID, upload_id: UUID, *, lock: bool = False
) -> QuoteUpload:
    query = select(QuoteUpload).where(
        QuoteUpload.id == upload_id,
        QuoteUpload.quote_check_id == quote_check_id,
        QuoteUpload.status != QuoteUploadStatus.REMOVED,
    )
    upload = await session.scalar(query.with_for_update() if lock else query)
    if upload is None:
        raise NotFoundError("File not found")
    return upload


def _part_sizes(size_bytes: int) -> dict[int, int]:
    starts = range(0, size_bytes, PART_BYTES)
    return {n: min(PART_BYTES, size_bytes - start) for n, start in enumerate(starts, start=1)}


def _ticket(
    storage: StorageService, upload: QuoteUpload, sent: dict[int, str] | None
) -> QuoteUploadTicket:
    parts = []
    if upload.status is QuoteUploadStatus.UPLOADING and sent is not None:
        assert upload.raw_key is not None
        parts = [
            UploadPart(
                number=number,
                upload_url=storage.presign_part(
                    upload.raw_key, upload.storage_upload_id, number, size
                ),
            )
            for number, size in _part_sizes(upload.size_bytes).items()
            if number not in sent
        ]
    return QuoteUploadTicket(
        id=upload.id, status=upload.status, part_bytes=PART_BYTES, missing_parts=parts
    )


@router.get(f"{GUEST}/files/{{upload_id}}")
async def get_quote_upload_ticket(
    upload_id: UUID, quote_check_id: QuoteCheckId, session: Session, storage: Storage
) -> QuoteUploadTicket:
    """New addresses for the pieces that storage does not have yet."""
    upload = await _find(session, quote_check_id, upload_id)
    sent: dict[int, str] | None = {}
    if upload.status is QuoteUploadStatus.UPLOADING and upload.raw_key:
        sent = await storage.list_parts(upload.raw_key, upload.storage_upload_id)
    return _ticket(storage, upload, sent)


@router.post(f"{GUEST}/files/{{upload_id}}/complete", status_code=202)
async def complete_quote_upload(
    upload_id: UUID,
    quote_check_id: QuoteCheckId,
    request: Request,
    session: Session,
    storage: Storage,
) -> QuoteUploadTicket:
    """Safe to repeat. The worker then checks the file."""
    upload = await _find(session, quote_check_id, upload_id, lock=True)
    if upload.status is QuoteUploadStatus.UPLOADING:
        assert upload.raw_key is not None
        sent = await storage.list_parts(upload.raw_key, upload.storage_upload_id)
        # Null when an earlier call joined the parts but could not save that.
        if sent is not None:
            if missing := sorted(set(_part_sizes(upload.size_bytes)) - set(sent)):
                raise ConflictError(
                    "Some parts of the file are missing",
                    error_code="UPLOAD_INCOMPLETE",
                    details={"missing_parts": missing},
                )
            await storage.complete_multipart(upload.raw_key, upload.storage_upload_id, sent)
        upload.status = QuoteUploadStatus.PROCESSING
        await session.commit()
    if upload.status is QuoteUploadStatus.PROCESSING:
        queue: ArqRedis = request.app.state.queue
        # The fixed ID makes ARQ drop a second copy of the same task.
        await queue.enqueue_job(
            "process_quote_upload",
            get_request_id(),
            str(upload.id),
            _job_id=f"quote-upload:{upload.id}",
        )
    return _ticket(storage, upload, sent={})


@router.delete(f"{GUEST}/files/{{upload_id}}", status_code=204)
async def remove_quote_upload(
    upload_id: UUID,
    quote_check_id: QuoteCheckId,
    request: Request,
    session: Session,
    storage: Storage,
) -> None:
    upload = await _find(session, quote_check_id, upload_id, lock=True)
    await unregister_quote_file(request.app.state.core_client, quote_check_id, upload_id)
    was_uploading = upload.status is QuoteUploadStatus.UPLOADING
    upload.status = QuoteUploadStatus.REMOVED
    await session.commit()
    # If storage fails now, the hourly clean-up deletes the rest.
    if was_uploading and upload.raw_key:
        await storage.abort_multipart(upload.raw_key, upload.storage_upload_id)
    await delete_unneeded(storage, upload)
    await session.commit()


@router.get("/quote-checks/{quote_check_id}/files")
async def get_quote_files(
    quote_check_id: UUID,
    request: Request,
    user: AuthUser,
    credentials: Annotated[HTTPAuthorizationCredentials, Depends(HTTPBearer())],
    session: Session,
    storage: Storage,
) -> QuoteFilesOut:
    """Signed addresses, only for the family whose quote it is and for reviewers."""
    ids = await get_quote_file_ids(
        request.app.state.core_client,
        credentials.credentials,
        quote_check_id,
        for_review=user.role in ("reviewer", "admin"),
    )
    uploads = await session.scalars(
        select(QuoteUpload).where(
            QuoteUpload.id.in_(ids),
            QuoteUpload.quote_check_id == quote_check_id,
            QuoteUpload.status == QuoteUploadStatus.READY,
        )
    )
    return QuoteFilesOut(
        files=[
            QuoteFileUrls(
                id=upload.id,
                url=storage.presign_download(upload.object_key or ""),
                thumb_url=storage.presign_download(upload.thumb_key or ""),
            )
            for upload in uploads
        ],
        expires_in=DOWNLOAD_URL_SECONDS,
    )
