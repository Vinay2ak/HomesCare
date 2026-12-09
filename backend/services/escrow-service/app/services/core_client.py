"""Client for core-api's internal job lookup."""

from typing import Literal
from uuid import UUID

import httpx
from pydantic import BaseModel

from homecare_shared.auth import INTERNAL_KEY_HEADER, get_auth_settings
from homecare_shared.context import get_request_id
from homecare_shared.exceptions import AppError, NotFoundError
from homecare_shared.logging import REQUEST_ID_HEADER


class CoreJob(BaseModel):
    id: UUID
    home_id: UUID
    homeowner_id: UUID
    worker_id: UUID | None
    job_source: Literal["PLATFORM_BOOKED", "EXTERNAL_LOCAL_WORKER"]
    status: str
    estimated_min_inr: int
    estimated_max_inr: int
    final_amount_inr: int | None


async def fetch_job(client: httpx.AsyncClient, job_id: UUID) -> CoreJob:
    try:
        response = await client.get(
            f"/internal/jobs/{job_id}",
            headers={
                INTERNAL_KEY_HEADER: get_auth_settings().internal_service_key.get_secret_value(),
                REQUEST_ID_HEADER: get_request_id() or "",
            },
        )
        if response.status_code == 404:
            raise NotFoundError("Job not found")
        response.raise_for_status()
    except httpx.HTTPError as exc:
        raise AppError(
            "The job could not be verified. Try again.",
            status_code=503,
            error_code="CORE_API_UNAVAILABLE",
        ) from exc
    return CoreJob.model_validate_json(response.content)
