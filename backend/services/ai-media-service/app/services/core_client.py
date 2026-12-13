"""Asks core-api who owns a home, and what a link may be used for."""

from uuid import UUID

import httpx

from app.models import QuoteUpload
from homecare_shared.auth import INTERNAL_KEY_HEADER, get_auth_settings
from homecare_shared.context import get_request_id
from homecare_shared.exceptions import AppError, ConflictError, NotFoundError
from homecare_shared.logging import REQUEST_ID_HEADER


async def require_own_home(
    client: httpx.AsyncClient, access_token: str, home_id: UUID, asset_id: UUID | None
) -> None:
    try:
        response = await client.get(
            f"/homes/{home_id}",
            headers={
                "Authorization": f"Bearer {access_token}",
                REQUEST_ID_HEADER: get_request_id() or "",
            },
        )
        if response.status_code == 404:
            raise NotFoundError("Home not found")
        response.raise_for_status()
    except httpx.HTTPError as exc:
        raise AppError(
            "The home could not be verified. Try again.",
            status_code=503,
            error_code="CORE_API_UNAVAILABLE",
        ) from exc
    if asset_id and str(asset_id) not in {asset["id"] for asset in response.json()["assets"]}:
        raise NotFoundError("Asset not found in this home")


async def resolve_worker_link(client: httpx.AsyncClient, worker_magic_token: str) -> UUID:
    """Return the job a magic link belongs to, if the link can still submit proof."""
    try:
        response = await client.post(
            "/internal/worker-links/resolve",
            json={"worker_magic_token": worker_magic_token},
            headers={
                INTERNAL_KEY_HEADER: get_auth_settings().internal_service_key.get_secret_value(),
                REQUEST_ID_HEADER: get_request_id() or "",
            },
        )
        if response.status_code == 404:
            raise NotFoundError("This link is not valid")
        response.raise_for_status()
    except httpx.HTTPError as exc:
        raise AppError(
            "The link could not be verified. Try again.",
            status_code=503,
            error_code="CORE_API_UNAVAILABLE",
        ) from exc
    link = response.json()
    if not link["can_submit_proof"]:
        raise ConflictError("Proof can no longer be added to this job", error_code="PROOF_CLOSED")
    return UUID(link["job_id"])


# --- Quote checks --------------------------------------------------------------


async def _quote_call(
    client: httpx.AsyncClient,
    method: str,
    path: str,
    *,
    access_token: str | None = None,
    json: object = None,
) -> httpx.Response:
    """Pass core-api's refusals on as they are: it decides what a link may do."""
    if access_token:
        credentials = {"Authorization": f"Bearer {access_token}"}
    else:
        key = get_auth_settings().internal_service_key.get_secret_value()
        credentials = {INTERNAL_KEY_HEADER: key}
    try:
        response = await client.request(
            method, path, json=json, headers=credentials | {REQUEST_ID_HEADER: get_request_id() or ""}
        )
        if response.status_code in (404, 409, 410):
            error = response.json()
            raise AppError(
                error["message"], status_code=response.status_code, error_code=error["error_code"]
            )
        response.raise_for_status()
    except httpx.HTTPError as exc:
        raise AppError(
            "The link could not be verified. Try again.",
            status_code=503,
            error_code="CORE_API_UNAVAILABLE",
        ) from exc
    return response


async def resolve_quote_upload(client: httpx.AsyncClient, device_key: str) -> UUID:
    """Return the quote check that this phone may add files to."""
    response = await _quote_call(
        client, "POST", "/internal/quote-uploads/resolve", json={"device_key": device_key}
    )
    return UUID(response.json()["quote_check_id"])


async def register_quote_file(client: httpx.AsyncClient, upload: QuoteUpload) -> bool:
    """Return False when the quote was sent in the meantime."""
    try:
        await _quote_call(
            client,
            "PUT",
            f"/internal/quote-checks/{upload.quote_check_id}/files",
            json={
                "id": str(upload.id),
                "purpose": upload.purpose,
                "capture_code": upload.capture_code,
            },
        )
    except AppError as exc:
        if exc.status_code in (404, 409):
            return False
        raise
    return True


async def unregister_quote_file(
    client: httpx.AsyncClient, quote_check_id: UUID, upload_id: UUID
) -> None:
    await _quote_call(
        client, "DELETE", f"/internal/quote-checks/{quote_check_id}/files/{upload_id}"
    )


async def get_quote_file_ids(
    client: httpx.AsyncClient, access_token: str, quote_check_id: UUID, *, for_review: bool
) -> list[UUID]:
    """Answers the quote's own family, and reviewers; for others core-api returns 404."""
    path = "/reviews" if for_review else "/quote-checks"
    response = await _quote_call(
        client, "GET", f"{path}/{quote_check_id}", access_token=access_token
    )
    return [UUID(file["id"]) for file in response.json()["files"]]
