import asyncio
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID, uuid4

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from test_domain import (  # noqa: F401  (home, asset and make_job are fixtures)
    BY_ROLE,
    OWNER,
    WORKER_ID,
    Json,
    asset,
    home,
    make_job,
    ok,
    submit,
)

from app.workers.event_consumer import handle_event
from homecare_shared.auth import get_auth_settings
from homecare_shared.events import (
    EscrowDisputedEvent,
    EscrowEvent,
    EscrowFundedEvent,
    EscrowRefundedEvent,
    EscrowReleasedEvent,
)

SERVICE = {"X-Internal-Service-Key": get_auth_settings().internal_service_key.get_secret_value()}


@pytest.fixture
def job(client: TestClient, make_job: Callable[..., Json]) -> Json:  # noqa: F811
    created = make_job("PLATFORM_BOOKED")
    body = {"worker_id": WORKER_ID}
    return ok(client.patch(f"/jobs/{created['id']}/assign", json=body, headers=OWNER))


def event(kind: type, job: Json, **extra: Any) -> EscrowEvent:
    return kind(
        escrow_id=uuid4(), job_id=job["id"], homeowner_id=BY_ROLE["homeowner"].user_id,
        technician_id=WORKER_ID, amount_minor=120_000, currency="INR", **extra,
    )


def released(job: Json) -> EscrowEvent:
    return event(EscrowReleasedEvent, job, payout_reference="out")


def disputed(job: Json) -> EscrowEvent:
    return event(EscrowDisputedEvent, job, raised_by=uuid4(), reason="x")


def refunded(job: Json) -> EscrowEvent:
    return event(EscrowRefundedEvent, job, refund_reference="r", reason="x")


def deliver(client: TestClient, *events: EscrowEvent) -> None:
    """All at once, as happens when two workers hold the same message."""

    async def run() -> None:
        engine = client.app.state.engine  # type: ignore[attr-defined]
        await asyncio.gather(*(handle_event(engine, item) for item in events))

    assert client.portal is not None
    client.portal.call(run)


def query(client: TestClient, sql: str, **params: Any) -> Any:
    async def run() -> Any:
        async with client.app.state.engine.begin() as connection:  # type: ignore[attr-defined]
            result = await connection.execute(text(sql), params)
            return result.scalar() if result.returns_rows else None

    assert client.portal is not None
    return client.portal.call(run)


def completed_count(client: TestClient) -> int:
    sql = "SELECT completed_jobs_count FROM worker_profiles WHERE user_id = :id"
    return query(client, sql, id=UUID(WORKER_ID)) or 0


def read_job(client: TestClient, job: Json) -> Json:
    return ok(client.get(f"/jobs/{job['id']}", headers=OWNER))


def test_release_completes_the_job_once(
    client: TestClient, job: Json, home: Json, asset: Json  # noqa: F811
) -> None:
    broken = {"health_status": "NEEDS_REPAIR"}
    ok(client.patch(f"/assets/{asset['id']}", json=broken, headers=OWNER))
    second = {"category": "RO", "health_status": "SERVICE_DUE"}
    ok(client.post(f"/homes/{home['id']}/assets", json=second, headers=OWNER), 201)
    ok(submit(client, job), 201)
    before = completed_count(client)

    message = released(job)
    deliver(client, message, message, message)
    deliver(client, message)

    done = read_job(client, job)
    assert done["status"] == "COMPLETED"
    assert done["warranty"]["duration_days"] == 60
    assert done["warranty"]["status"] == "ACTIVE"
    assert done["proof"]["approved_at"] is not None
    assert completed_count(client) == before + 1
    detail = ok(client.get(f"/homes/{home['id']}", headers=OWNER))
    assert detail["home_health_score"] == 85  # (100 + 70) / 2
    serviced = next(a for a in detail["assets"] if a["id"] == asset["id"])
    assert serviced["health_status"] == "HEALTHY"
    assert serviced["last_serviced_at"] == done["warranty"]["starts_at"]


def test_dispute_then_resolution(client: TestClient, make_job: Any, job: Json) -> None:  # noqa: F811
    deliver(client, event(EscrowFundedEvent, job, payment_reference="p"))
    assert read_job(client, job)["status"] == "ASSIGNED"
    deliver(client, disputed(job))
    assert read_job(client, job)["status"] == "DISPUTED"
    deliver(client, refunded(job))
    assert read_job(client, job)["status"] == "CANCELLED"
    # Late or repeated events cannot reopen a finished job.
    deliver(client, disputed(job))
    deliver(client, released(job))
    after = read_job(client, job)
    assert (after["status"], after["warranty"]) == ("CANCELLED", None)


def test_release_after_dispute_completes(client: TestClient, job: Json) -> None:
    deliver(client, disputed(job))
    deliver(client, released(job))
    deliver(client, disputed(job))
    assert read_job(client, job)["status"] == "COMPLETED"


def test_unknown_job_is_skipped(client: TestClient) -> None:
    deliver(client, released({"id": str(uuid4())}))


def test_proof_locks_escrow(client: TestClient, job: Json) -> None:
    escrow_id = str(uuid4())
    requests: list[httpx.Request] = []

    def handle(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        return httpx.Response(200, json={"id": escrow_id})

    client.app.state.escrow_client = httpx.AsyncClient(  # type: ignore[attr-defined]
        transport=httpx.MockTransport(handle), base_url="http://escrow"
    )
    ok(submit(client, job), 201)
    assert [(r.method, r.url.path) for r in requests] == [
        ("GET", f"/internal/escrows/jobs/{job['id']}"),
        ("POST", f"/escrow/{escrow_id}/lock-proof"),
    ]
    assert requests[1].headers["Idempotency-Key"] == f"proof-{job['id']}"
    assert requests[1].headers["X-Internal-Service-Key"]


def test_proof_is_saved_when_escrow_is_down(client: TestClient, job: Json) -> None:
    ok(submit(client, job), 201)  # The test settings point at a closed port.
    assert read_job(client, job)["status"] == "PROOF_SUBMITTED"


def test_notification_context(client: TestClient, job: Json) -> None:
    url = f"/internal/jobs/{job['id']}/notification-context"
    assert client.get(url, headers=OWNER).status_code == 401
    context = ok(client.get(url, headers=SERVICE))
    assert context["worker"]["phone"] == BY_ROLE["technician"].phone
    assert context["homeowner"]["phone"] == BY_ROLE["homeowner"].phone
    assert context["worker_magic_token"] == job["worker_magic_token"]
    assert context["warranty"] is None
    deliver(client, released(job))
    assert ok(client.get(url, headers=SERVICE))["warranty"]["status"] == "ACTIVE"


def test_expiring_warranties(client: TestClient, job: Json) -> None:
    deliver(client, released(job))
    warranty_id = read_job(client, job)["warranty"]["id"]

    def listed(days_left: float) -> bool:
        query(
            client, "UPDATE warranties SET expires_at = :at WHERE id = :id",
            at=datetime.now(UTC) + timedelta(days=days_left), id=UUID(warranty_id),
        )
        rows = ok(client.get("/internal/warranties/expiring", headers=SERVICE))
        return warranty_id in [row["warranty_id"] for row in rows]

    assert [listed(days) for days in (8, 6.9, 0.1, -0.1)] == [False, True, True, False]
