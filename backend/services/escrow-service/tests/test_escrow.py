from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from itertools import product
from typing import Any
from uuid import uuid4

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError

from app.models import EscrowStatus
from app.services.escrow import calculate_breakdown
from app.services.outbox import publish_pending
from app.services.state_machine import ensure_transition
from homecare_shared.auth import CurrentUser, create_access_token, get_auth_settings
from homecare_shared.events import ESCROW_EVENT_ADAPTER, ESCROW_STREAM
from homecare_shared.exceptions import ConflictError

Json = dict[str, Any]
OWNER, WORKER, ADMIN, STRANGER = (
    CurrentUser(user_id=uuid4(), role=role, phone="+910000000000")
    for role in ("homeowner", "technician", "admin", "homeowner")
)
SERVICE = {"X-Internal-Service-Key": get_auth_settings().internal_service_key.get_secret_value()}
DISPUTE = {"reason": "Still leaking", "evidence_keys": ["jobs/a/leak.jpg"]}


def headers(user: CurrentUser | None, key: str | None = None) -> dict[str, str]:
    auth = {"Authorization": f"Bearer {create_access_token(user)}"} if user else dict(SERVICE)
    return auth | {"Idempotency-Key": key or uuid4().hex}


def ok(response: httpx.Response, status: int = 200) -> Any:
    assert response.status_code == status, response.text
    return response.json()


def error(response: httpx.Response) -> tuple[int, str]:
    return response.status_code, response.json()["error_code"]


INVALID = (409, "INVALID_STATE_TRANSITION")


@pytest.fixture
def job(client: TestClient) -> Json:
    """The job core-api reports. Tests change it in place."""
    data: Json = {
        "id": str(uuid4()), "home_id": str(uuid4()), "homeowner_id": str(OWNER.user_id),
        "worker_id": str(WORKER.user_id), "job_source": "PLATFORM_BOOKED", "status": "ASSIGNED",
        "estimated_min_inr": 500, "estimated_max_inr": 50_000, "final_amount_inr": None,
    }

    def handle(request: httpx.Request) -> httpx.Response:
        assert request.headers["X-Internal-Service-Key"]
        found = request.url.path == f"/internal/jobs/{data['id']}"
        return httpx.Response(200, json=data) if found else httpx.Response(404, json={})

    client.app.state.core_client = httpx.AsyncClient(  # type: ignore[attr-defined]
        transport=httpx.MockTransport(handle), base_url="http://core"
    )
    return data


@pytest.fixture
def escrow(client: TestClient, job: Json) -> Json:
    body = {"job_id": job["id"], "gross_amount_paise": 150_000}
    return ok(client.post("/escrow", json=body, headers=headers(OWNER)), 201)


@pytest.fixture
def post(client: TestClient, escrow: Json) -> Callable[..., httpx.Response]:
    def send(
        action: str, user: CurrentUser | None, key: str | None = None, body: Json | None = None
    ) -> httpx.Response:
        return client.post(
            f"/escrow/{escrow['id']}/{action}", json=body, headers=headers(user, key)
        )

    return send


def detail(client: TestClient, job: Json) -> Json:
    return ok(client.get(f"/escrow/job/{job['id']}", headers=headers(OWNER)))


def run(client: TestClient, function: Callable[..., Any], *args: Any) -> Any:
    assert client.portal is not None
    return client.portal.call(function, *args)


def published(client: TestClient, job: Json) -> list[Any]:
    async def read() -> list[Any]:
        state = client.app.state  # type: ignore[attr-defined]
        # The relay may hold the lock, or may already have published everything.
        while await unpublished(client):
            await publish_pending(state.engine, state.redis)
        return await state.redis.xrange(ESCROW_STREAM)

    events = [ESCROW_EVENT_ADAPTER.validate_json(f["data"]) for _, f in run(client, read)]
    return [event for event in events if str(event.job_id) == job["id"]]


async def unpublished(client: TestClient) -> int:
    async with client.app.state.engine.connect() as connection:  # type: ignore[attr-defined]
        return await connection.scalar(
            text("SELECT count(*) FROM outbox_events WHERE published_at IS NULL")
        )


@pytest.mark.parametrize(
    ("gross", "fee", "reserve", "payout"),
    [
        (10_000, 1_000, 1_000, 8_000),
        (2_000_000, 200_000, 200_000, 1_600_000),
        (5_000_000, 500_000, 200_000, 4_300_000),
        (101, 10, 10, 81),
        (109, 10, 10, 89),
    ],
)
def test_breakdown(gross: int, fee: int, reserve: int, payout: int) -> None:
    result = calculate_breakdown(gross)
    assert (result.platform_fee_paise, result.warranty_reserve_paise) == (fee, reserve)
    assert result.worker_payout_paise == payout
    assert fee + reserve + payout == gross


def test_every_transition() -> None:
    s = EscrowStatus
    allowed = {
        (s.CREATED, s.FUNDED), (s.FUNDED, s.PROOF_LOCKED), (s.PROOF_LOCKED, s.RELEASED),
        (s.FUNDED, s.DISPUTED), (s.PROOF_LOCKED, s.DISPUTED),
        (s.DISPUTED, s.RELEASED), (s.DISPUTED, s.REFUNDED),
    }
    for pair in product(s, s):
        if pair in allowed:
            ensure_transition(*pair)
        else:
            with pytest.raises(ConflictError) as caught:
                ensure_transition(*pair)
            assert caught.value.error_code == "INVALID_STATE_TRANSITION"


def test_full_release(client: TestClient, job: Json, escrow: Json, post: Any) -> None:
    assert (escrow["status"], escrow["version"], escrow["worker_payout_paise"]) == (
        "CREATED", 1, 120_000,
    )
    for action in ("lock-proof", "release"):
        assert error(post(action, None if action == "lock-proof" else OWNER)) == INVALID
    assert error(post("dispute", OWNER, body=DISPUTE)) == INVALID

    funded = ok(post("fund", OWNER))
    assert (funded["status"], funded["version"]) == ("FUNDED", 2)
    assert funded["external_reference_id"].startswith("sim_pay_")
    assert error(post("fund", OWNER)) == INVALID
    assert error(post("release", OWNER)) == INVALID

    assert error(post("lock-proof", WORKER)) == (409, "PROOF_NOT_SUBMITTED")
    job["status"] = "PROOF_SUBMITTED"
    assert ok(post("lock-proof", WORKER))["status"] == "PROOF_LOCKED"
    assert ok(post("release", OWNER))["status"] == "RELEASED"
    for action, body in (("fund", None), ("release", None), ("dispute", DISPUTE)):
        assert error(post(action, OWNER, body=body)) == INVALID

    ledger = detail(client, job)["ledger"]
    assert [(e["from_state"], e["to_state"], e["amount_paise"]) for e in ledger] == [
        (None, "CREATED", 150_000),
        ("CREATED", "FUNDED", 150_000),
        ("FUNDED", "PROOF_LOCKED", 150_000),
        ("PROOF_LOCKED", "RELEASED", 120_000),
    ]
    assert [(e.event_type, e.amount_minor) for e in published(client, job)] == [
        ("escrow.funded", 150_000), ("escrow.released", 120_000),
    ]


def test_replay_returns_the_original_response(
    client: TestClient, job: Json, escrow: Json, post: Any
) -> None:
    first = post("fund", OWNER, "fund-key-0001")
    ok(post("lock-proof", None))
    replay = post("fund", OWNER, "fund-key-0001")  # The escrow has since moved on.
    assert (replay.status_code, replay.content) == (first.status_code, first.content)
    assert replay.headers["Idempotent-Replayed"] == "true"
    assert "Idempotent-Replayed" not in first.headers
    assert len(detail(client, job)["ledger"]) == 3
    assert len(published(client, job)) == 1

    assert error(post("release", OWNER, "fund-key-0001")) == (422, "IDEMPOTENCY_KEY_REUSED")
    missing = client.post(
        f"/escrow/{escrow['id']}/release",
        headers={"Authorization": headers(OWNER)["Authorization"]},
    )
    assert missing.status_code == 422
    assert post("release", OWNER, "core-approval:release").status_code == 422


def test_create_is_idempotent(client: TestClient, job: Json) -> None:
    body = {"job_id": job["id"], "gross_amount_paise": 150_000}
    first = client.post("/escrow", json=body, headers=headers(OWNER, "create-key-1"))
    replay = client.post("/escrow", json=body, headers=headers(OWNER, "create-key-1"))
    assert (replay.status_code, replay.content) == (201, first.content)
    assert error(client.post("/escrow", json=body, headers=headers(OWNER))) == (409, "ESCROW_EXISTS")
    other = body | {"gross_amount_paise": 160_000}
    assert error(client.post("/escrow", json=other, headers=headers(OWNER, "create-key-1"))) == (
        422, "IDEMPOTENCY_KEY_REUSED",
    )
    assert len(detail(client, job)["ledger"]) == 1


def test_concurrent_requests_take_effect_once(client: TestClient, job: Json) -> None:
    body = {"job_id": job["id"], "gross_amount_paise": 150_000}
    with ThreadPoolExecutor(8) as pool:

        def burst(url: str, keys: list[str], json: Json | None = None) -> list[httpx.Response]:
            return list(
                pool.map(lambda key: client.post(url, json=json, headers=headers(OWNER, key)), keys)
            )

        created = burst("/escrow", ["same-key-1"] * 8, body)
        assert {r.status_code for r in created} == {201}
        assert len({r.content for r in created}) == 1
        escrow_id = created[0].json()["id"]

        funded = burst(f"/escrow/{escrow_id}/fund", [f"different-{n}" for n in range(8)])
        assert sorted(r.status_code for r in funded) == [200] + [409] * 7
    assert len(detail(client, job)["ledger"]) == 2


@pytest.mark.parametrize(
    ("outcome", "dispute_status", "event", "amount"),
    [
        ("RELEASED", "RESOLVED_RELEASE", "escrow.released", 120_000),
        ("REFUNDED", "RESOLVED_REFUND", "escrow.refunded", 150_000),
    ],
)
def test_dispute_resolution(
    client: TestClient, job: Json, post: Any,
    outcome: str, dispute_status: str, event: str, amount: int,
) -> None:
    ok(post("fund", OWNER))
    dispute = ok(post("dispute", WORKER, body=DISPUTE), 201)
    assert (dispute["status"], dispute["raised_by_id"]) == ("OPEN", str(WORKER.user_id))
    assert error(post("release", OWNER)) == INVALID
    approval = {"approved_by": str(OWNER.user_id), "final_amount_inr": 1_500}
    internal = f"/internal/escrows/jobs/{job['id']}/release"
    assert error(client.post(internal, json=approval, headers=SERVICE)) == INVALID

    url = f"/disputes/{dispute['id']}/resolve"
    body = {"outcome": outcome, "resolution_notes": "Photos reviewed"}
    assert error(client.post(url, json=body, headers=headers(OWNER))) == (403, "FORBIDDEN")
    bad = body | {"outcome": "FUNDED"}
    assert client.post(url, json=bad, headers=headers(ADMIN)).status_code == 422

    resolved = client.post(url, json=body, headers=headers(ADMIN, "resolve-key-1"))
    assert ok(resolved)["status"] == dispute_status
    replay = client.post(url, json=body, headers=headers(ADMIN, "resolve-key-1"))
    assert replay.content == resolved.content
    assert error(client.post(url, json=body, headers=headers(ADMIN))) == INVALID

    assert detail(client, job)["escrow"]["status"] == outcome
    last = published(client, job)[-1]
    assert (last.event_type, last.amount_minor) == (event, amount)


def test_who_can_do_what(client: TestClient, job: Json, escrow: Json, post: Any) -> None:
    for action, body in (("fund", None), ("lock-proof", None), ("release", None), ("dispute", DISPUTE)):
        assert post(action, STRANGER, body=body).status_code == 404
        # An admin resolves disputes but cannot move money directly.
        assert post(action, ADMIN, body=body).status_code == 404
    assert post("fund", WORKER).status_code == 403
    assert post("release", WORKER).status_code == 403
    assert post("lock-proof", OWNER).status_code == 403
    bad_key = {"X-Internal-Service-Key": "wrong", "Idempotency-Key": uuid4().hex}
    assert client.post(f"/escrow/{escrow['id']}/lock-proof", headers=bad_key).status_code == 401

    url = f"/escrow/job/{job['id']}"
    expected = {OWNER: 200, WORKER: 200, ADMIN: 200, STRANGER: 404}
    assert {u: client.get(url, headers=headers(u)).status_code for u in expected} == expected
    body = {"job_id": job["id"], "gross_amount_paise": 150_000}
    assert client.post("/escrow", json=body, headers=headers(STRANGER)).status_code == 404


def test_create_validates_the_job(client: TestClient, job: Json) -> None:
    def create(user: CurrentUser = OWNER, amount: Any = 150_000) -> httpx.Response:
        body = {"job_id": job["id"], "gross_amount_paise": amount}
        return client.post("/escrow", json=body, headers=headers(user))

    assert create(STRANGER).status_code == 404
    for amount in (49_999, 5_000_001):
        assert error(create(amount=amount)) == (422, "AMOUNT_OUT_OF_RANGE")
    for amount in (150_000.0, "150000", -1, 0):
        assert create(amount=amount).status_code == 422
    for field, value in (
        ("job_source", "EXTERNAL_LOCAL_WORKER"), ("worker_id", None), ("status", "COMPLETED"),
    ):
        original, job[field] = job[field], value
        assert error(create()) == (409, "JOB_NOT_ELIGIBLE")
        job[field] = original
    job["final_amount_inr"] = 1_600
    assert error(create()) == (422, "AMOUNT_OUT_OF_RANGE")
    ok(create(amount=160_000), 201)


def test_core_api_outage(client: TestClient) -> None:
    body = {"job_id": str(uuid4()), "gross_amount_paise": 150_000}
    response = client.post("/escrow", json=body, headers=headers(OWNER))
    assert error(response) == (503, "CORE_API_UNAVAILABLE")


def test_fund_rejects_a_reassigned_job(job: Json, post: Any) -> None:
    job["worker_id"] = str(uuid4())
    assert error(post("fund", OWNER)) == (409, "WORKER_CHANGED")


def test_release_through_core_approval(
    client: TestClient, job: Json, escrow: Json, post: Any
) -> None:
    url = f"/internal/escrows/jobs/{job['id']}"
    body = {"approved_by": str(OWNER.user_id), "final_amount_inr": 1_500}

    def approve(**change: Any) -> httpx.Response:
        return client.post(f"{url}/release", json=body | change, headers=SERVICE)

    assert client.post(f"{url}/release", json=body, headers=headers(OWNER)).status_code == 401
    assert ok(client.get(url, headers=SERVICE))["id"] == escrow["id"]
    assert error(client.get(f"/internal/escrows/jobs/{uuid4()}", headers=SERVICE)) == (
        404, "ESCROW_NOT_FOUND",
    )
    assert error(approve()) == INVALID
    ok(post("fund", OWNER))
    assert error(approve(approved_by=str(STRANGER.user_id))) == (403, "NOT_THE_PAYER")
    assert error(approve(final_amount_inr=1_499)) == (409, "AMOUNT_MISMATCH")
    released = ok(approve())
    assert released["status"] == "RELEASED"
    assert ok(approve()) == released
    assert [e["to_state"] for e in detail(client, job)["ledger"]] == [
        "CREATED", "FUNDED", "PROOF_LOCKED", "RELEASED",
    ]
    assert len(published(client, job)) == 2


@pytest.mark.parametrize(
    "statement",
    ["UPDATE ledger_entries SET amount_paise = 1", "DELETE FROM ledger_entries", "TRUNCATE ledger_entries"],
)
def test_ledger_is_append_only(client: TestClient, escrow: Json, statement: str) -> None:
    async def tamper() -> None:
        async with client.app.state.engine.begin() as connection:  # type: ignore[attr-defined]
            await connection.execute(text(statement))

    with pytest.raises(DBAPIError, match="append-only"):
        run(client, tamper)


def test_events_survive_a_redis_outage(client: TestClient, job: Json, post: Any) -> None:
    class DownRedis:
        async def xadd(self, *_: Any, **__: Any) -> None:
            raise ConnectionError("redis is down")

    state = client.app.state  # type: ignore[attr-defined]
    working, state.redis = state.redis, DownRedis()
    ok(post("fund", OWNER))
    assert run(client, unpublished, client) >= 1
    state.redis = working
    assert [e.event_type for e in published(client, job)] == ["escrow.funded"]
