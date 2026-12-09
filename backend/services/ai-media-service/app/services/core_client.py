"""Asks core-api who owns a home and which job a magic link belongs to."""

from uuid import UUID

import httpx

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
