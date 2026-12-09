import json
from collections.abc import Callable
from typing import Any
from uuid import UUID, uuid4

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from homecare_shared.auth import CurrentUser, create_access_token, get_auth_settings
from homecare_shared.dev_tokens import DEV_USERS

Json = dict[str, Any]
BY_ROLE = {user.role: user for user in DEV_USERS}
PROOF: Json = {
    "before_photo_keys": ["jobs/a/before.jpg"],
    "after_photo_keys": ["jobs/a/after.jpg"],
    "final_amount_inr": 1500,
    "external_worker_name": "Ravi",
    "external_worker_phone": "+919876543210",
}


def auth(user: CurrentUser) -> dict[str, str]:
    return {"Authorization": f"Bearer {create_access_token(user)}"}


OWNER = auth(BY_ROLE["homeowner"])
STRANGER = auth(BY_ROLE["tenant"])
WORKER = auth(BY_ROLE["technician"])
WORKER_ID = str(BY_ROLE["technician"].user_id)


def ok(response: httpx.Response, status: int = 200) -> Any:
    assert response.status_code == status, response.text
    return response.json()


def error(response: httpx.Response) -> tuple[int, str]:
    return response.status_code, response.json()["error_code"]


@pytest.fixture
def home(client: TestClient) -> Json:
    body = {
        "nickname": "Nest", "address_line": "12 Secret Lane", "city": "Pune",
        "society_name": "Green Acres", "flat_number": "B-404",
    }
    return ok(client.post("/homes", json=body, headers=OWNER), 201)


@pytest.fixture
def asset(client: TestClient, home: Json) -> Json:
    room = ok(client.post(f"/homes/{home['id']}/rooms", json={"name": "Hall"}, headers=OWNER), 201)
    body = {"category": "AC", "brand": "Voltas", "serial_number": "SN-1", "room_id": room["id"]}
    return ok(client.post(f"/homes/{home['id']}/assets", json=body, headers=OWNER), 201)


@pytest.fixture
def make_job(client: TestClient, home: Json, asset: Json) -> Callable[..., Json]:
    def make(source: str = "EXTERNAL_LOCAL_WORKER", **extra: Any) -> Json:
        body = {
            "home_id": home["id"], "asset_id": asset["id"], "job_source": source,
            "category": "AC", "title": "AC not cooling", "description": "Warm air",
            "estimated_min_inr": 500, "estimated_max_inr": 2000,
        } | extra
        return ok(client.post("/jobs", json=body, headers=OWNER), 201)

    return make


def submit(client: TestClient, job: Json, **extra: Any) -> httpx.Response:
    return client.post(f"/worker-link/{job['worker_magic_token']}/submit-proof", json=PROOF | extra)


def mock_escrow(client: TestClient, status: int, body: Json | None = None) -> list[httpx.Request]:
    requests: list[httpx.Request] = []

    def handle(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        return httpx.Response(status, json=body or {})

    client.app.state.escrow_client = httpx.AsyncClient(  # type: ignore[attr-defined]
        transport=httpx.MockTransport(handle), base_url="http://escrow"
    )
    return requests


def test_home_detail_and_list(client: TestClient, home: Json, asset: Json) -> None:
    detail = ok(client.get(f"/homes/{home['id']}", headers=OWNER))
    assert detail["home_health_score"] == 85
    assert [room["name"] for room in detail["rooms"]] == ["Hall"]
    assert [a["id"] for a in detail["assets"]] == [asset["id"]]
    assert home["id"] in [h["id"] for h in ok(client.get("/homes", headers=OWNER))]
    assert home["id"] not in [h["id"] for h in ok(client.get("/homes", headers=STRANGER))]


def test_asset_update_and_qr(client: TestClient, asset: Json) -> None:
    url = f"/assets/{asset['id']}"
    updated = ok(client.patch(url, json={"health_status": "SERVICE_DUE", "room_id": None}, headers=OWNER))
    assert (updated["health_status"], updated["room_id"], updated["brand"]) == (
        "SERVICE_DUE", None, "Voltas",
    )
    assert client.patch(url, json={"category": None}, headers=OWNER).status_code == 422
    assert client.patch(url, json={"home_id": str(uuid4())}, headers=OWNER).status_code == 422
    assert ok(client.get(f"/assets/qr/{asset['qr_code_token']}", headers=OWNER))["id"] == asset["id"]


def test_external_job_full_flow(
    client: TestClient, home: Json, asset: Json, make_job: Callable[..., Json]
) -> None:
    job = make_job()
    card_response = client.get(f"/worker-link/{job['worker_magic_token']}")
    card = ok(card_response)
    assert card["can_submit_proof"] is True
    assert card["flat_number"] == "B-404"
    assert "Secret Lane" not in card_response.text
    assert error(client.post(f"/jobs/{job['id']}/approve", headers=OWNER)) == (409, "INVALID_JOB_STATUS")

    assert error(submit(client, job, external_worker_name=None)) == (422, "WORKER_DETAILS_REQUIRED")
    assert ok(submit(client, job), 201) == {"status": "PROOF_SUBMITTED"}
    assert error(submit(client, job)) == (409, "INVALID_JOB_STATUS")

    result = ok(client.post(f"/jobs/{job['id']}/approve", json={"warranty_days": 90}, headers=OWNER))
    assert result["escrow_release_requested"] is False
    done = result["job"]
    assert (done["status"], done["final_amount_inr"]) == ("COMPLETED", 1500)
    assert done["proof"]["approved_by_id"] == str(BY_ROLE["homeowner"].user_id)
    assert done["warranty"]["duration_days"] == 90
    assert done["warranty"]["certificate_code"].startswith("HC-WR-")
    assert error(client.post(f"/jobs/{job['id']}/approve", headers=OWNER)) == (409, "INVALID_JOB_STATUS")
    assert error(client.get(f"/worker-link/{job['worker_magic_token']}")) == (410, "LINK_EXPIRED")

    timeline_url = f"/homes/{home['id']}/timeline"
    timeline = ok(client.get(timeline_url, headers=OWNER))
    assert [e["event_type"] for e in timeline["items"]] == [
        "WARRANTY_ISSUED", "PROOF_SUBMITTED", "JOB_CREATED",
    ]
    page = ok(client.get(timeline_url, params={"limit": 1, "offset": 2}, headers=OWNER))
    assert page["total"] == 3
    assert [e["event_type"] for e in page["items"]] == ["JOB_CREATED"]

    passport_response = client.get(f"/passport/{home['public_passport_slug']}")
    passport = ok(passport_response)
    assert passport["verified_repair_count"] == 1
    assert len(passport["active_warranties"]) == 1
    assert passport["assets"][0]["room_name"] == "Hall"
    private = (
        "Secret Lane", "B-404", "Green Acres", "SN-1", "+91", "Ravi",
        asset["qr_code_token"], home["id"], home["owner_id"], job["worker_magic_token"],
    )
    assert [value for value in private if value in passport_response.text] == []


def test_warranty_claim(client: TestClient, home: Json, make_job: Callable[..., Json]) -> None:
    job = make_job()
    ok(submit(client, job), 201)
    warranty = ok(client.post(f"/jobs/{job['id']}/approve", headers=OWNER))["job"]["warranty"]
    url = f"/warranties/{warranty['id']}/claim"
    assert error(client.post(url, headers=STRANGER)) == (404, "NOT_FOUND")
    assert ok(client.post(url, headers=OWNER))["status"] == "CLAIMED"
    assert error(client.post(url, headers=OWNER)) == (409, "WARRANTY_CLAIMED")


def test_lapsed_warranty_reads_as_expired(
    client: TestClient, home: Json, make_job: Callable[..., Json]
) -> None:
    job = make_job()
    ok(submit(client, job), 201)
    warranty = ok(client.post(f"/jobs/{job['id']}/approve", headers=OWNER))["job"]["warranty"]

    async def expire() -> None:
        async with client.app.state.engine.begin() as connection:  # type: ignore[attr-defined]
            await connection.execute(
                text("UPDATE warranties SET expires_at = now() - interval '1 day' WHERE id = :id"),
                {"id": UUID(warranty["id"])},
            )

    assert client.portal is not None
    client.portal.call(expire)
    [listed] = ok(client.get(f"/homes/{home['id']}/warranties", headers=OWNER))
    assert listed["status"] == "EXPIRED"
    timeline = ok(client.get(f"/homes/{home['id']}/timeline", headers=OWNER))
    assert timeline["items"][0]["status"] == "EXPIRED"
    assert ok(client.get(f"/passport/{home['public_passport_slug']}"))["active_warranties"] == []
    assert error(client.post(f"/warranties/{warranty['id']}/claim", headers=OWNER)) == (
        409, "WARRANTY_EXPIRED",
    )


def test_platform_job_assign_and_escrow_release(
    client: TestClient, make_job: Callable[..., Json]
) -> None:
    job = make_job("PLATFORM_BOOKED")
    url = f"/jobs/{job['id']}"
    assert error(submit(client, job)) == (409, "INVALID_JOB_STATUS")
    not_a_worker = {"worker_id": str(BY_ROLE["tenant"].user_id)}
    assert client.patch(f"{url}/assign", json=not_a_worker, headers=OWNER).status_code == 404
    assert client.get(url, headers=WORKER).status_code == 404

    assigned = ok(client.patch(f"{url}/assign", json={"worker_id": WORKER_ID}, headers=OWNER))
    assert assigned["status"] == "ASSIGNED"
    ok(client.get(url, headers=WORKER))
    ok(submit(client, job), 201)
    assert client.post(f"{url}/approve", headers=WORKER).status_code == 404

    mock_escrow(client, 409, {"error_code": "AMOUNT_MISMATCH", "message": "Differs", "details": None})
    assert error(client.post(f"{url}/approve", headers=OWNER)) == (409, "AMOUNT_MISMATCH")
    mock_escrow(client, 500)
    assert error(client.post(f"{url}/approve", headers=OWNER)) == (503, "ESCROW_RELEASE_FAILED")
    detail = ok(client.get(url, headers=OWNER))
    assert (detail["status"], detail["warranty"]) == ("APPROVED", None)
    assert detail["proof"]["submitted_by_worker_id"] == WORKER_ID
    assert detail["proof"]["external_worker_name"] is None

    requests = mock_escrow(client, 202)
    assert ok(client.post(f"{url}/approve", headers=OWNER))["escrow_release_requested"] is True
    assert requests[0].url.path == f"/internal/escrows/jobs/{job['id']}/release"
    assert requests[0].headers["X-Internal-Service-Key"]
    assert json.loads(requests[0].content)["final_amount_inr"] == 1500

    mock_escrow(client, 404)
    assert ok(client.post(f"{url}/approve", headers=OWNER))["escrow_release_requested"] is False


def test_worker_cannot_change_once_escrow_exists(
    client: TestClient, make_job: Callable[..., Json]
) -> None:
    async def add_second_worker() -> None:
        async with client.app.state.engine.begin() as connection:  # type: ignore[attr-defined]
            await connection.execute(
                text(
                    "INSERT INTO users (id, phone, role, created_at) "
                    "VALUES (:id, '+919999999999', 'technician', now())"
                ),
                {"id": second},
            )

    second = uuid4()
    assert client.portal is not None
    client.portal.call(add_second_worker)
    job = make_job("PLATFORM_BOOKED")

    def assign(worker_id: str) -> httpx.Response:
        return client.patch(
            f"/jobs/{job['id']}/assign", json={"worker_id": worker_id}, headers=OWNER
        )

    ok(assign(WORKER_ID))
    mock_escrow(client, 200)
    assert error(assign(str(second))) == (409, "ESCROW_EXISTS")
    mock_escrow(client, 404)
    reassigned = ok(assign(str(second)))
    assert reassigned["worker_id"] == str(second)
    assert reassigned["worker_magic_token"] != job["worker_magic_token"]


def test_external_job_cannot_be_assigned(client: TestClient, make_job: Callable[..., Json]) -> None:
    response = client.patch(
        f"/jobs/{make_job()['id']}/assign", json={"worker_id": WORKER_ID}, headers=OWNER
    )
    assert error(response) == (409, "NOT_PLATFORM_JOB")


def test_strangers_are_locked_out(
    client: TestClient, home: Json, asset: Json, make_job: Callable[..., Json]
) -> None:
    job = make_job()
    home_url, job_url = f"/homes/{home['id']}", f"/jobs/{job['id']}"
    job_body = {
        "home_id": home["id"], "job_source": "PLATFORM_BOOKED", "category": "AC",
        "title": "x", "description": "x",
    }
    calls: list[tuple[str, str, Json | None]] = [
        ("GET", home_url, None),
        ("GET", f"{home_url}/timeline", None),
        ("GET", f"{home_url}/warranties", None),
        ("POST", f"{home_url}/rooms", {"name": "x"}),
        ("POST", f"{home_url}/assets", {"category": "AC"}),
        ("PATCH", f"/assets/{asset['id']}", {"brand": "x"}),
        ("GET", f"/assets/qr/{asset['qr_code_token']}", None),
        ("POST", "/jobs", job_body),
        ("GET", job_url, None),
        ("PATCH", f"{job_url}/assign", {"worker_id": WORKER_ID}),
        ("POST", f"{job_url}/approve", {}),
    ]
    for method, url, body in calls:
        assert client.request(method, url, json=body, headers=STRANGER).status_code == 404, url
        assert client.request(method, url, json=body).status_code == 401, url
    assert ok(client.get("/jobs", headers=STRANGER))["items"] == []


def test_cannot_mix_records_from_two_homes(client: TestClient, asset: Json) -> None:
    other = ok(
        client.post("/homes", json={"nickname": "B", "address_line": "x", "city": "y"}, headers=OWNER),
        201,
    )
    body = {"category": "AC", "room_id": asset["room_id"]}
    assert client.post(f"/homes/{other['id']}/assets", json=body, headers=OWNER).status_code == 404
    job = {
        "home_id": other["id"], "asset_id": asset["id"], "job_source": "PLATFORM_BOOKED",
        "category": "AC", "title": "x", "description": "x",
    }
    assert client.post("/jobs", json=job, headers=OWNER).status_code == 404


def test_input_validation(client: TestClient, home: Json, make_job: Callable[..., Json]) -> None:
    job = make_job()
    for bad in (
        {"before_photo_keys": []},
        {"after_photo_keys": ["../../etc/passwd"]},
        {"after_photo_keys": ["https://evil.example/x.jpg"]},
        {"final_amount_inr": 0},
        {"notes": "nul\x00byte"},
    ):
        assert submit(client, job, **bad).status_code == 422, bad
    body = {
        "home_id": home["id"], "job_source": "PLATFORM_BOOKED", "category": "AC", "title": "x",
        "description": "x", "estimated_min_inr": 10, "estimated_max_inr": 5,
    }
    assert client.post("/jobs", json=body, headers=OWNER).status_code == 422
    assert client.get("/passport/%00").status_code == 422


def test_who_may_create_homes(client: TestClient) -> None:
    body = {"nickname": "x", "address_line": "x", "city": "x"}
    assert error(client.post("/homes", json=body, headers=WORKER)) == (403, "FORBIDDEN")
    ghost = auth(CurrentUser(user_id=uuid4(), role="homeowner", phone="+911111111111"))
    assert error(client.post("/homes", json=body, headers=ghost)) == (401, "USER_NOT_FOUND")


def test_internal_job_lookup(client: TestClient, home: Json, make_job: Callable[..., Json]) -> None:
    job = make_job()
    url = f"/internal/jobs/{job['id']}"
    assert client.get(url, headers=OWNER).status_code == 401
    key = {"X-Internal-Service-Key": get_auth_settings().internal_service_key.get_secret_value()}
    found = ok(client.get(url, headers=key))
    assert (found["homeowner_id"], found["estimated_max_inr"]) == (home["owner_id"], 2000)
    assert "worker_magic_token" not in found
    assert client.get(f"/internal/jobs/{uuid4()}", headers=key).status_code == 404


def test_home_summary_and_detail_fields(
    client: TestClient, home: Json, asset: Json, make_job: Callable[..., Json]
) -> None:
    url = f"/homes/{home['id']}"
    assert ok(client.get(f"{url}/summary", headers=OWNER)) == {
        "home_health_score": 85, "active_warranty_count": 0, "verified_repair_count": 0,
        "total_spend_inr": 0,
    }
    job = make_job()
    ok(submit(client, job), 201)
    assert ok(client.get(f"{url}/summary", headers=OWNER))["total_spend_inr"] == 0
    code = ok(client.post(f"/jobs/{job['id']}/approve", headers=OWNER))["job"]["warranty"][
        "certificate_code"
    ]
    assert ok(client.get(f"{url}/summary", headers=OWNER)) == {
        "home_health_score": 100, "active_warranty_count": 1, "verified_repair_count": 1,
        "total_spend_inr": 1500,
    }
    assert client.get(f"{url}/summary", headers=STRANGER).status_code == 404

    [listed] = ok(client.get(url, headers=OWNER))["assets"]
    assert listed["qr_code_token"] == asset["qr_code_token"]
    entries = ok(client.get(f"{url}/timeline", headers=OWNER))["items"]
    assert {(e["job_source"], e["final_amount_inr"]) for e in entries} == {
        ("EXTERNAL_LOCAL_WORKER", 1500)
    }
    assert [e["certificate_code"] for e in entries] == [code, None, None]
    [warranty] = ok(client.get(f"{url}/warranties", headers=OWNER))
    assert (warranty["job_title"], warranty["category"], warranty["status"]) == (
        "AC not cooling", "AC", "ACTIVE",
    )
