import asyncio
from hashlib import sha256
from typing import Any
from uuid import UUID

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from test_domain import (  # noqa: F401  (home, asset and make_job are fixtures)
    OWNER,
    WORKER,
    Json,
    asset,
    error,
    home,
    make_job,
    ok,
    submit,
)

from app.services.consents import NOTICE_VERSION
from app.services.otp import UnconfiguredOtpSender, otp_key, request_otp, verify_otp
from homecare_shared.auth import get_auth_settings
from homecare_shared.exceptions import UnauthorizedError

PHONE = "+12025550100"


def request_code(client: TestClient, phone: str = PHONE) -> str:
    return ok(client.post("/auth/request-otp", json={"phone": phone}))["dev_otp"]


def verify(client: TestClient, otp: str, phone: str = PHONE, **extra: Any) -> httpx.Response:
    return client.post("/auth/verify-otp", json={"phone": phone, "otp": otp} | extra)


def wrong(otp: str) -> str:
    return f"{(int(otp) + 1) % 1_000_000:06d}"


def bearer(login: Json) -> dict[str, str]:
    return {"Authorization": f"Bearer {login['access_token']}"}


def test_sign_up_then_log_in(client: TestClient) -> None:
    otp = request_code(client)
    first = ok(verify(client, otp, full_name="Meera"))
    assert (first["is_new_user"], first["user"]["role"]) == (True, "homeowner")
    assert ok(client.get("/auth/me", headers=bearer(first))) == first["user"]
    home_body = {"nickname": "x", "address_line": "x", "city": "x"}
    early = client.post("/homes", json=home_body, headers=bearer(first))
    assert error(early) == (403, "NOTICE_NOT_ACCEPTED")
    notice = {"kind": "NOTICE", "notice_version": NOTICE_VERSION, "language": "en"}
    first["user"] = ok(client.post("/me/consents", json=notice, headers=bearer(first)))
    assert first["user"]["has_accepted_notice"] and not first["user"]["allows_home_media"]
    ok(client.post("/homes", json=home_body, headers=bearer(first)), 201)

    assert error(verify(client, otp)) == (401, "OTP_INVALID")  # Codes work once.

    # A returning user cannot change role by asking for another one.
    again = ok(verify(client, request_code(client), role="technician", full_name="Other"))
    assert again["is_new_user"] is False
    assert again["user"] == first["user"]


def test_wrong_codes_use_up_the_attempts(client: TestClient) -> None:
    phone = "+12025550101"
    otp = request_code(client, phone)
    for _ in range(5):
        assert error(verify(client, wrong(otp), phone)) == (401, "OTP_INVALID")
    assert error(verify(client, otp, phone)) == (401, "OTP_INVALID")


def test_code_belongs_to_one_phone(client: TestClient) -> None:
    otp = request_code(client, "+12025550102")
    assert error(verify(client, otp, "+12025550103")) == (401, "OTP_INVALID")


def test_expired_code(client: TestClient) -> None:
    phone = "+12025550104"
    otp = request_code(client, phone)
    redis = client.app.state.redis  # type: ignore[attr-defined]
    assert client.portal is not None
    assert 0 < client.portal.call(redis.ttl, otp_key(phone)) <= 300
    client.portal.call(redis.delete, otp_key(phone))
    assert error(verify(client, otp, phone)) == (401, "OTP_INVALID")


def test_code_requests_are_limited(client: TestClient) -> None:
    phone = "+12025550105"
    for _ in range(5):
        request_code(client, phone)
    limited = client.post("/auth/request-otp", json={"phone": phone})
    assert error(limited) == (429, "OTP_LIMIT_REACHED")
    assert int(limited.headers["Retry-After"]) > 0


def test_parallel_use_of_one_code(client: TestClient) -> None:
    async def race() -> int:
        state = client.app.state  # type: ignore[attr-defined]
        otp = await request_otp(state.redis, state.otp_sender, "+12025550106")
        assert otp
        results = await asyncio.gather(
            *(verify_otp(state.redis, "+12025550106", otp) for _ in range(4)),
            return_exceptions=True,
        )
        assert all(r is None or isinstance(r, UnauthorizedError) for r in results)
        return results.count(None)

    assert client.portal is not None
    assert client.portal.call(race) == 1


@pytest.mark.parametrize(
    "change", [{"role": "admin"}, {"phone": "98765"}, {"phone": "abc"}, {"otp": "12345"}]
)
def test_rejected_input(client: TestClient, change: Json) -> None:
    body = {"phone": PHONE, "otp": "123456"} | change
    assert client.post("/auth/verify-otp", json=body).status_code == 422


def test_without_an_sms_provider(client: TestClient) -> None:
    client.app.state.otp_sender = UnconfiguredOtpSender()  # type: ignore[attr-defined]
    response = client.post("/auth/request-otp", json={"phone": "+12025550107"})
    assert error(response) == (503, "OTP_DELIVERY_NOT_CONFIGURED")


def test_worker_cannot_reach_a_home(
    client: TestClient, home: Json, asset: Json  # noqa: F811
) -> None:
    for url in (f"/homes/{home['id']}", f"/homes/{home['id']}/timeline",
                f"/homes/{home['id']}/warranties", f"/assets/qr/{asset['qr_code_token']}"):
        assert client.get(url, headers=WORKER).status_code == 404, url
    change = client.patch(f"/assets/{asset['id']}", json={"brand": "x"}, headers=WORKER)
    assert change.status_code == 404


def test_worker_directory(client: TestClient) -> None:
    phone = "+12025550108"
    login = ok(verify(client, request_code(client, phone), phone, role="technician", full_name="Ravi"))
    worker_id = login["user"]["id"]

    def listed(**params: Any) -> list[Json]:
        items = ok(client.get("/workers", params=params, headers=OWNER))["items"]
        return [item for item in items if item["id"] == worker_id]

    assert listed() == []  # Nobody is verified by signing up.

    async def verify_worker() -> None:
        async with client.app.state.engine.begin() as connection:  # type: ignore[attr-defined]
            await connection.execute(
                text(
                    "UPDATE worker_profiles SET is_verified = true, skills = '[\"AC\"]', "
                    "rating_average = 4.8, rating_count = 12 WHERE user_id = :id"
                ),
                {"id": UUID(worker_id)},
            )

    assert client.portal is not None
    client.portal.call(verify_worker)
    [worker] = listed(skill="AC")
    assert (worker["rating_average"], worker["skills"]) == (4.8, ["AC"])
    assert "phone" not in worker
    assert listed(skill="RO") == []
    assert client.get("/workers").status_code == 401


def test_worker_link_lookup(client: TestClient, make_job: Any) -> None:  # noqa: F811
    job = make_job()
    url, body = "/internal/worker-links/resolve", {"worker_magic_token": job["worker_magic_token"]}
    assert client.post(url, json=body, headers=OWNER).status_code == 401
    key = get_auth_settings().internal_service_key.get_secret_value()
    service = {"X-Internal-Service-Key": key}
    expected = {"job_id": job["id"], "can_submit_proof": True}
    assert ok(client.post(url, json=body, headers=service)) == expected
    ok(submit(client, job), 201)
    assert ok(client.post(url, json=body, headers=service))["can_submit_proof"] is False
    unknown = client.post(url, json={"worker_magic_token": "nope"}, headers=service)
    assert unknown.status_code == 404


def test_refresh_and_logout(client: TestClient) -> None:
    phone = "+12025550109"
    login = verify(client, request_code(client, phone), phone)
    cookie = login.headers["set-cookie"].lower()
    assert "httponly" in cookie and "samesite=strict" in cookie and "path=/api/core/auth" in cookie
    first = login.cookies["hc_refresh"]

    def call(action: str, token: str | None) -> httpx.Response:
        client.cookies.clear()
        headers = {"Cookie": f"hc_refresh={token}"} if token else {}
        return client.post(f"/auth/{action}", headers=headers)

    refreshed = call("refresh", first)
    body = ok(refreshed)
    assert body["user"] == login.json()["user"]
    ok(client.get("/auth/me", headers=bearer(body)))
    second = refreshed.cookies["hc_refresh"]
    assert second != first

    # A second tab may still use the old token, but only for a moment.
    ok(call("refresh", first))
    redis = client.app.state.redis  # type: ignore[attr-defined]
    assert client.portal is not None
    ttls = [client.portal.call(redis.ttl, f"core:refresh:{sha256(t.encode()).hexdigest()}")
            for t in (first, second)]
    assert 0 < ttls[0] <= 30 < ttls[1]

    assert call("logout", second).status_code == 204
    assert error(call("refresh", second)) == (401, "SESSION_ENDED")
    assert error(call("refresh", None)) == (401, "SESSION_ENDED")
    assert error(call("refresh", "nonsense")) == (401, "SESSION_ENDED")
