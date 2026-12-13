import time
from typing import Any
from uuid import uuid4

import httpx
import pytest
from fastapi.testclient import TestClient

from app import add_staff
from app.services import two_step
from homecare_shared.crypto import phone_hash
from tests.test_auth import bearer, request_code, verify
from tests.test_domain import Json, error, ok
from tests.test_quotes import run_sql

# From RFC 6238, appendix B (SHA-1, the last six digits).
RFC_SECRET = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"


@pytest.fixture
def phone(client: TestClient) -> str:
    number = f"+91{uuid4().int % 10**10:010d}"
    client.portal.call(add_staff.main, "reviewer", number, "Nisha")  # type: ignore[union-attr]
    return number


def first_step(client: TestClient, phone: str) -> Json:
    return ok(verify(client, request_code(client, phone), phone))


def second_step(client: TestClient, ticket: str, code: str) -> httpx.Response:
    return client.post("/auth/two-step", json={"ticket": ticket, "code": code})


def code_for(secret: str, steps_later: int = 0) -> str:
    return two_step.code_at(secret, int(time.time()) // 30 + steps_later)


def set_up(client: TestClient, phone: str) -> tuple[str, Any]:
    first = first_step(client, phone)
    return first["secret"], second_step(client, first["ticket"], code_for(first["secret"]))


@pytest.mark.parametrize(
    ("seconds", "code"), [(59, "287082"), (1111111109, "081804"), (20000000000, "353130")]
)
def test_codes_follow_the_standard(seconds: int, code: str) -> None:
    assert two_step.code_at(RFC_SECRET, seconds // 30) == code


def test_staff_need_both_steps(client: TestClient, phone: str) -> None:
    first = verify(client, request_code(client, phone), phone)
    assert "access_token" not in ok(first) and "set-cookie" not in first.headers
    assert first.json()["secret"] in first.json()["app_address"]

    secret, login = set_up(client, phone)
    assert ok(login)["user"]["role"] == "reviewer"
    assert "hc_refresh" in login.headers["set-cookie"]
    ok(client.get("/reviews", headers=bearer(login.json())))

    # The secret is shown once. After that only a new code from the app works.
    again = first_step(client, phone)
    assert again["secret"] is None and again["app_address"] is None
    used = second_step(client, again["ticket"], code_for(secret))
    assert error(used) == (401, "CODE_INVALID")
    ok(second_step(client, again["ticket"], code_for(secret, steps_later=1)))


def test_an_older_first_ticket_cannot_replace_the_app(client: TestClient, phone: str) -> None:
    older = first_step(client, phone)
    ok(set_up(client, phone)[1])
    attempt = second_step(client, older["ticket"], code_for(older["secret"], steps_later=1))
    assert error(attempt) == (401, "CODE_INVALID")


def test_few_guesses(client: TestClient, phone: str) -> None:
    first = first_step(client, phone)
    right = code_for(first["secret"])
    wrong = f"{(int(right) + 1) % 1_000_000:06d}"
    for _ in range(5):
        assert error(second_step(client, first["ticket"], wrong)) == (401, "CODE_INVALID")
    assert error(second_step(client, first["ticket"], right)) == (401, "TWO_STEP_ENDED")
    assert error(second_step(client, "x" * 43, right)) == (401, "TWO_STEP_ENDED")


def test_a_lost_phone(client: TestClient, phone: str) -> None:
    old_secret, login = set_up(client, phone)
    client.portal.call(add_staff.main, "reset", phone)  # type: ignore[union-attr]
    client.cookies.clear()
    cookie = {"Cookie": f"hc_refresh={login.cookies['hc_refresh']}"}
    assert error(client.post("/auth/refresh", headers=cookie)) == (401, "SESSION_ENDED")
    assert first_step(client, phone)["secret"] not in (None, old_secret)
    actions = run_sql(
        client,
        "SELECT action FROM audit_log JOIN users ON users.id = user_id "
        "WHERE phone_hash = :hash ORDER BY occurred_at",
        hash=phone_hash(phone),
    )
    assert [action for (action,) in actions][-1] == "TWO_STEP_RESET"


def test_codes_are_limited_by_network_too(client: TestClient) -> None:
    def ask(number: int, ip: str) -> httpx.Response:
        body = {"phone": f"+9198{number:08d}"}
        return client.post("/auth/request-otp", json=body, headers={"X-Real-IP": ip})

    for number in range(60):
        ok(ask(number, "203.0.113.7"))
    assert error(ask(60, "203.0.113.7")) == (429, "OTP_LIMIT_REACHED")
    ok(ask(60, "203.0.113.8"))
