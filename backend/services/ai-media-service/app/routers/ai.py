from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Path, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.deps import AuthUser, Session, Storage, Vision, count_ai_usage, limit_ai_usage
from app.models import AIDiagnosis, MediaPurpose
from app.schemas import (
    AssetLabelOut,
    DiagnoseRequest,
    DiagnosisOut,
    ExtractRequest,
    InvoiceOut,
)
from app.services.core_client import require_own_home, resolve_worker_link
from app.services.media import IMAGE_TYPES, find_media, load_document
from homecare_shared.exceptions import NotFoundError

router = APIRouter(prefix="/ai", tags=["ai"])

# Handlers commit after reading, which returns the database connection to the
# pool before the slow storage and model calls.


@router.post("/diagnose", status_code=201, dependencies=[Depends(limit_ai_usage)])
async def diagnose(
    body: DiagnoseRequest,
    request: Request,
    credentials: Annotated[HTTPAuthorizationCredentials, Depends(HTTPBearer())],
    user: AuthUser,
    session: Session,
    storage: Storage,
    vision: Vision,
) -> DiagnosisOut:
    media = await find_media(session, body.photo_keys, uploaded_by=user.user_id)
    await session.commit()
    await require_own_home(
        request.app.state.core_client, credentials.credentials, body.home_id, body.asset_id
    )
    photos = [await load_document(storage, item, IMAGE_TYPES) for item in media]
    answer = await vision.diagnose(body.category, body.description, photos)

    record = AIDiagnosis(
        home_id=body.home_id,
        asset_id=body.asset_id,
        user_id=user.user_id,
        category=body.category,
        user_description=body.description,
        photo_keys=body.photo_keys,
        result_json=answer.result.model_dump(mode="json"),
        confidence_score=answer.result.confidence_score,
        model_used=answer.model_used,
    )
    session.add(record)
    await session.commit()
    return DiagnosisOut.from_record(record)


@router.get("/diagnoses/{diagnosis_id}")
async def get_diagnosis(diagnosis_id: UUID, user: AuthUser, session: Session) -> DiagnosisOut:
    record = await session.get(AIDiagnosis, diagnosis_id)
    if record is None or (record.user_id != user.user_id and user.role != "admin"):
        raise NotFoundError("Diagnosis not found")
    return DiagnosisOut.from_record(record)


@router.post("/extract-invoice", dependencies=[Depends(limit_ai_usage)])
async def extract_invoice(
    body: ExtractRequest, user: AuthUser, session: Session, storage: Storage, vision: Vision
) -> InvoiceOut:
    """The bill may be one that the worker uploaded, so the caller need not be the uploader."""
    [media] = await find_media(session, [body.object_key])
    await session.commit()
    document = await load_document(storage, media, IMAGE_TYPES | {"application/pdf"})
    answer = await vision.extract_invoice(document)
    return InvoiceOut(**answer.result.model_dump(), model_used=answer.model_used)


@router.post("/worker-link/{worker_magic_token}/extract-invoice")
async def extract_worker_invoice(
    worker_magic_token: Annotated[str, Path(pattern=r"^[A-Za-z0-9_-]{1,64}$")],
    body: ExtractRequest,
    request: Request,
    session: Session,
    storage: Storage,
    vision: Vision,
) -> InvoiceOut:
    """No login: the link's token allows reading a bill uploaded for its own job."""
    job_id = await resolve_worker_link(request.app.state.core_client, worker_magic_token)
    [media] = await find_media(session, [body.object_key])
    if media.job_id != job_id or media.purpose is not MediaPurpose.INVOICE:
        raise NotFoundError("File not found", details={"object_keys": [body.object_key]})
    await session.commit()
    await count_ai_usage(request, job_id)
    document = await load_document(storage, media, IMAGE_TYPES | {"application/pdf"})
    answer = await vision.extract_invoice(document)
    return InvoiceOut(**answer.result.model_dump(), model_used=answer.model_used)


@router.post("/extract-asset-label", dependencies=[Depends(limit_ai_usage)])
async def extract_asset_label(
    body: ExtractRequest, user: AuthUser, session: Session, storage: Storage, vision: Vision
) -> AssetLabelOut:
    [media] = await find_media(session, [body.object_key], uploaded_by=user.user_id)
    await session.commit()
    photo = await load_document(storage, media, IMAGE_TYPES)
    answer = await vision.extract_asset_label(photo)
    return AssetLabelOut(**answer.result.model_dump(), model_used=answer.model_used)
