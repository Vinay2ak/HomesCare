"""Client for escrow-service's internal API.

Contract: POST /internal/escrows/jobs/{job_id}/release
  body  {"approved_by": uuid, "final_amount_inr": int}
  2xx   release accepted; must be idempotent per job, because callers retry
  404   no escrow exists for the job
  409   the escrow cannot be released as it stands; retrying will not help

GET /internal/escrows/jobs/{job_id} returns 200, or 404 when there is none.
POST /escrow/{escrow_id}/lock-proof records that proof was submitted.
"""

import logging
from uuid import UUID

import httpx

from homecare_shared.auth import INTERNAL_KEY_HEADER, get_auth_settings
from homecare_shared.context import get_request_id
from homecare_shared.exceptions import AppError, ConflictError
from homecare_shared.logging import REQUEST_ID_HEADER

logger = logging.getLogger(__name__)


def _headers() -> dict[str, str]:
    return {
        INTERNAL_KEY_HEADER: get_auth_settings().internal_service_key.get_secret_value(),
        REQUEST_ID_HEADER: get_request_id() or "",
    }


async def escrow_exists(client: httpx.AsyncClient, job_id: UUID) -> bool:
    try:
        response = await client.get(f"/internal/escrows/jobs/{job_id}", headers=_headers())
        if response.status_code == 404:
            return False
        response.raise_for_status()
    except httpx.HTTPError as exc:
        raise AppError(
            "Escrow could not be checked. Try again.",
            status_code=503,
            error_code="ESCROW_UNAVAILABLE",
        ) from exc
    return True


async def request_release(
    client: httpx.AsyncClient, job_id: UUID, approved_by: UUID, final_amount_inr: int
) -> bool:
    """Return False when the job has no escrow."""
    try:
        response = await client.post(
            f"/internal/escrows/jobs/{job_id}/release",
            json={"approved_by": str(approved_by), "final_amount_inr": final_amount_inr},
            headers=_headers(),
        )
        if response.status_code == 404:
            return False
        if response.status_code == 409:
            error = response.json()
            raise ConflictError(
                f"The approval is saved, but escrow was not released. {error['message']}",
                error_code=error["error_code"],
                details=error["details"],
            )
        response.raise_for_status()
    except httpx.HTTPError as exc:
        raise AppError(
            "The approval is saved, but escrow release failed. Approve again to retry.",
            status_code=503,
            error_code="ESCROW_RELEASE_FAILED",
        ) from exc
    return True


async def lock_proof(client: httpx.AsyncClient, job_id: UUID) -> None:
    """Move the job's escrow, if any, to PROOF_LOCKED.

    Never raises: the proof is already saved, and approving the job locks an
    escrow that this call did not reach.
    """
    try:
        found = await client.get(f"/internal/escrows/jobs/{job_id}", headers=_headers())
        if found.status_code == 404:
            return
        found.raise_for_status()
        response = await client.post(
            f"/escrow/{found.json()['id']}/lock-proof",
            headers=_headers() | {"Idempotency-Key": f"proof-{job_id}"},
        )
        response.raise_for_status()
    except httpx.HTTPError as exc:
        logger.warning(
            "escrow proof lock failed", extra={"job_id": str(job_id), "error": repr(exc)}
        )
