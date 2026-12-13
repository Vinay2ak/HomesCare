import asyncio
import hashlib
import hmac
import json
from collections.abc import Callable, Iterator
from typing import Any
from uuid import uuid4

import httpx
import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.config import Settings
from app.services.payment_links import RAZORPAY_URL, RazorpayLinks, create_payment_links
from tests.test_domain import OWNER, STRANGER, Json, asset, error, home, ok  # noqa: F401
from tests.test_quotes import run_sql
from tests.test_reviews import FAIR, claim, decide, events, judge, send  # noqa: F401

FEE, PLAN = 14900, 49900
CAPACITOR = [{"item": "capacitor", "amount_paise": 60000}]


class FakeRazorpay:
    """Answers like api.razorpay.com, and remembers its links."""

    def __init__(self) -> None:
        self.links: dict[str, Json] = {}
        self.requests: list[httpx.Request] = []
        self.is_down = False

    def pay(self, link_id: str) -> str:
        payment_id = f"pay_{uuid4().hex[:14]}"
        self.links[link_id] |= {
            "status": "paid",
            "amount_paid": self.links[link_id]["amount"],
            "payments": [{"payment_id": payment_id, "status": "captured", "method": "upi"}],
        }
        return payment_id

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        if self.is_down:
            return httpx.Response(502, text="bad gateway")
        path = request.url.path.removeprefix("/v1/payment_links").strip("/")
        if not path:
            body = json.loads(request.content)
            link_id = f"plink_{uuid4().hex[:14]}"
            self.links[link_id] = body | {
                "id": link_id, "status": "created", "amount_paid": 0, "payments": None,
                "short_url": f"https://rzp.io/i/{link_id[-7:]}",
            }
            return httpx.Response(200, json=self.links[link_id])
        link_id, _, action = path.partition("/")
        link = self.links[link_id]
        if action == "cancel":
            if link["status"] != "created":
                return httpx.Response(400, json={"error": {"code": "BAD_REQUEST_ERROR"}})
            link["status"] = "cancelled"
        return httpx.Response(200, json=link)


@pytest.fixture
def razorpay(client: TestClient) -> Iterator[FakeRazorpay]:
    fake = FakeRazorpay()
    http = httpx.AsyncClient(
        base_url=RAZORPAY_URL, auth=("rzp_test_x", "secret"), transport=httpx.MockTransport(fake)
    )
    simulated = client.app.state.payment_links  # type: ignore[attr-defined]
    client.app.state.payment_links = RazorpayLinks(http, "http://web.test", is_live=False)  # type: ignore[attr-defined]
    yield fake
    client.app.state.payment_links = simulated  # type: ignore[attr-defined]


@pytest.fixture
def approve(client: TestClient, send: Callable[..., Json]) -> Callable[..., Json]:  # noqa: F811
    """Takes a quote all the way to the family's yes."""

    def run(lines: list[Json] = CAPACITOR, quote: Json | None = None) -> Json:
        sent = send(lines, quote)
        ok(claim(client, sent))
        ok(judge(client, sent, *[FAIR for _ in sent["lines"]]))
        return ok(decide(client, sent, "APPROVE"))

    return run


def fee(client: TestClient, quote: Json, kind: str = "CHECK", who: Json = OWNER) -> Any:
    return client.post(f"/quote-checks/{quote['id']}/fee", json={"kind": kind}, headers=who)


def simulate(client: TestClient, payment: Json, who: Json = OWNER) -> Any:
    return client.post(f"/payments/{payment['id']}/simulate", headers=who)


def read(client: TestClient, quote: Json) -> Json:
    return ok(client.get(f"/quote-checks/{quote['id']}", headers=OWNER))


def use_plan(client: TestClient, quote: Json) -> Any:
    return client.post(f"/quote-checks/{quote['id']}/use-plan", headers=OWNER)


def plan_of(client: TestClient, home: Json) -> Any:  # noqa: F811
    return ok(client.get(f"/homes/{home['id']}/plan", headers=OWNER))


def webhook(client: TestClient, body: Json, event_id: str | None = None, key: str = "test-webhook-secret") -> Any:
    raw = json.dumps(body).encode()
    headers = {
        "X-Razorpay-Signature": hmac.new(key.encode(), raw, hashlib.sha256).hexdigest(),
        "X-Razorpay-Event-Id": event_id or uuid4().hex,
    }
    return client.post("/payments/razorpay-webhook", content=raw, headers=headers)


def paid_message(link: Json, payment_id: str) -> Json:
    return {
        "event": "payment_link.paid",
        "payload": {
            "payment_link": {"entity": link | {"payments": None}},
            "payment": {"entity": {"id": payment_id, "status": "captured"}},
        },
    }


# --- One check -----------------------------------------------------------------


def test_prices_are_shown_before_anyone_pays(client: TestClient) -> None:
    assert ok(client.get("/payments/prices", headers=OWNER)) == {
        "check_paise": FEE, "plan_paise": PLAN, "plan_checks": 6, "is_open": True, "is_test": True,
    }


def test_the_fee_for_one_check(client: TestClient, approve: Callable[..., Json]) -> None:
    quote = approve()
    payment = ok(fee(client, quote))
    assert (payment["amount_paise"], payment["status"]) == (FEE, "PENDING")
    assert payment["link_url"] == f"http://web.test/payments/{payment['id']}/test"
    assert ok(fee(client, quote))["id"] == payment["id"]  # A second click is not a second fee.
    assert read(client, quote)["status"] == "APPROVED"

    assert ok(simulate(client, payment))["status"] == "PAID"
    assert ok(simulate(client, payment))["status"] == "PAID"
    paid = read(client, quote)
    assert (paid["status"], paid["is_paid_by_plan"]) == ("PAID", False)
    assert paid["paid_at"]
    assert events(client, quote).count("PAID") == 1
    assert error(fee(client, quote)) == (409, "INVALID_QUOTE_STATUS")


def test_no_fee_unless_the_quote_is_approved(
    client: TestClient, send: Callable[..., Json]  # noqa: F811
) -> None:
    refused = (409, "INVALID_QUOTE_STATUS")
    quote = send(CAPACITOR)
    assert error(fee(client, quote)) == refused
    ok(claim(client, quote))
    ok(judge(client, quote, FAIR))
    assert error(fee(client, quote)) == refused
    assert error(use_plan(client, quote)) == refused
    ok(decide(client, quote, "REJECT"))
    assert error(fee(client, quote)) == refused
    assert error(fee(client, quote, "PLAN")) == refused


def test_payments_are_private(client: TestClient, approve: Callable[..., Json]) -> None:
    quote = approve()
    payment = ok(fee(client, quote))
    url = f"/payments/{payment['id']}"
    assert fee(client, quote, who=STRANGER).status_code == 404
    assert client.get(url, headers=STRANGER).status_code == 404
    assert client.post(f"{url}/refresh", headers=STRANGER).status_code == 404
    assert simulate(client, payment, STRANGER).status_code == 404
    assert client.get(url).status_code == 401
    assert client.get(f"/homes/{quote['home_id']}/plan", headers=STRANGER).status_code == 404
    assert client.post(f"/homes/{quote['home_id']}/plan", headers=STRANGER).status_code == 404


def test_without_a_provider_nobody_can_pay(
    client: TestClient, approve: Callable[..., Json]
) -> None:
    quote = approve()
    links = client.app.state.payment_links  # type: ignore[attr-defined]
    client.app.state.payment_links = None  # type: ignore[attr-defined]
    try:
        assert not ok(client.get("/payments/prices", headers=OWNER))["is_open"]
        assert error(fee(client, quote)) == (503, "PAYMENTS_CLOSED")
    finally:
        client.app.state.payment_links = links  # type: ignore[attr-defined]


# --- The yearly plan -----------------------------------------------------------


def test_a_plan_covers_six_checks(
    client: TestClient, home: Json, approve: Callable[..., Json]  # noqa: F811
) -> None:
    assert plan_of(client, home) is None
    first = approve()
    single = ok(fee(client, first))
    bought = ok(fee(client, first, "PLAN"))
    assert bought["amount_paise"] == PLAN
    # The link for one check is closed, so that nobody pays for both.
    assert error(simulate(client, single)) == (409, "PAYMENT_CLOSED")

    ok(simulate(client, bought))
    assert read(client, first)["is_paid_by_plan"]
    assert plan_of(client, home)["checks_left"] == 5
    for left in (4, 3, 2, 1, 0):
        quote = approve()
        if left == 4:
            assert error(fee(client, quote, "PLAN")) == (409, "PLAN_ACTIVE")
            again = client.post(f"/homes/{home['id']}/plan", headers=OWNER)
            assert error(again) == (409, "PLAN_ACTIVE")
        assert ok(use_plan(client, quote))["status"] == "PAID"
        assert plan_of(client, home)["checks_left"] == left
    last = approve()
    assert error(use_plan(client, last)) == (409, "NO_PLAN")
    ok(simulate(client, ok(fee(client, last, "PLAN"))))
    assert plan_of(client, home)["checks_left"] == 5


def test_a_plan_ends(
    client: TestClient, home: Json, approve: Callable[..., Json]  # noqa: F811
) -> None:
    quote = approve()
    assert error(use_plan(client, quote)) == (409, "NO_PLAN")
    payment = ok(client.post(f"/homes/{home['id']}/plan", headers=OWNER))
    assert ok(client.post(f"/homes/{home['id']}/plan", headers=OWNER))["id"] == payment["id"]
    ok(simulate(client, payment))
    assert read(client, quote)["status"] == "APPROVED"  # It was bought for the home only.
    sql = "UPDATE home_plans SET starts_at = now() - interval '2 days', ends_at = now() WHERE home_id = :id"
    run_sql(client, sql, id=home["id"])
    assert plan_of(client, home) is None
    assert error(use_plan(client, quote)) == (409, "NO_PLAN")


# --- Razorpay ------------------------------------------------------------------


def test_razorpay_link(
    client: TestClient, razorpay: FakeRazorpay, approve: Callable[..., Json]
) -> None:
    quote = approve()
    payment = ok(fee(client, quote))
    assert payment["link_url"].startswith("https://rzp.io/")
    [created] = razorpay.requests
    assert created.url == f"{RAZORPAY_URL}/payment_links"
    asked = json.loads(created.content)
    assert (asked["amount"], asked["currency"], asked["accept_partial"]) == (FEE, "INR", False)
    assert asked["reference_id"] == payment["id"].replace("-", "")
    assert asked["callback_url"] == f"http://web.test/payments/{payment['id']}"
    assert "Secret Lane" not in created.content.decode() and "+91" not in created.content.decode()
    assert simulate(client, payment).status_code == 404  # No pretending with a real provider.

    refresh = f"/payments/{payment['id']}/refresh"
    assert ok(client.post(refresh, headers=OWNER))["status"] == "PENDING"
    [link_id] = razorpay.links
    razorpay.pay(link_id)
    assert ok(client.post(refresh, headers=OWNER))["status"] == "PAID"
    assert read(client, quote)["status"] == "PAID"


def test_webhook_is_signed_and_counts_once(
    client: TestClient, razorpay: FakeRazorpay, approve: Callable[..., Json]
) -> None:
    quote = approve()
    ok(fee(client, quote))
    [link_id] = razorpay.links
    message = paid_message(razorpay.links[link_id], razorpay.pay(link_id))
    assert error(webhook(client, message, key="guess")) == (400, "BAD_SIGNATURE")
    assert client.post("/payments/razorpay-webhook", content=b"{}").status_code == 400
    assert read(client, quote)["status"] == "APPROVED"

    for event_id in ("evt_1", "evt_1", "evt_2"):
        ok(webhook(client, message, event_id))
    assert read(client, quote)["status"] == "PAID"
    assert events(client, quote).count("PAID") == 1
    rows = run_sql(client, "SELECT id FROM webhook_events WHERE id IN ('evt_1', 'evt_2')")
    assert len(rows) == 2


def test_webhooks_that_change_nothing(
    client: TestClient, razorpay: FakeRazorpay, approve: Callable[..., Json]
) -> None:
    quote = approve()
    ok(fee(client, quote))
    [link] = razorpay.links.values()
    unpaid = paid_message(link, "pay_a")
    too_little = paid_message(link | {"status": "paid", "amount_paid": 100}, "pay_b")
    unknown = paid_message(link | {"id": "plink_x", "status": "paid", "amount_paid": FEE}, "pay_c")
    expired = {"event": "payment_link.expired", "payload": {"payment_link": {"entity": link}}}
    for message in (unpaid, too_little, unknown, expired):
        ok(webhook(client, message))
    assert read(client, quote)["status"] == "APPROVED"


def test_money_that_arrives_while_choosing_a_plan(
    client: TestClient, razorpay: FakeRazorpay, approve: Callable[..., Json]
) -> None:
    """The family paid on the first link, came back, and chose the plan before we heard of it."""
    quote = approve()
    ok(fee(client, quote))
    [link_id] = razorpay.links
    razorpay.pay(link_id)
    assert error(fee(client, quote, "PLAN")) == (409, "ALREADY_PAID")
    paid = read(client, quote)
    assert (paid["status"], paid["is_paid_by_plan"]) == ("PAID", False)
    assert len(razorpay.links) == 1


def test_an_old_link_is_replaced(
    client: TestClient, razorpay: FakeRazorpay, approve: Callable[..., Json]
) -> None:
    quote = approve()
    first = ok(fee(client, quote))
    run_sql(client, "UPDATE payments SET expires_at = now() WHERE id = :id", id=first["id"])
    second = ok(fee(client, quote))
    assert second["id"] != first["id"]
    assert [link["status"] for link in razorpay.links.values()] == ["cancelled", "created"]


def test_razorpay_is_down(
    client: TestClient, razorpay: FakeRazorpay, approve: Callable[..., Json]
) -> None:
    quote = approve()
    razorpay.is_down = True
    assert error(fee(client, quote)) == (503, "PAYMENT_PROVIDER_UNAVAILABLE")
    razorpay.is_down = False
    ok(fee(client, quote))


def test_payment_settings(monkeypatch: pytest.MonkeyPatch) -> None:
    def links(**values: str) -> Any:
        created = create_payment_links(Settings(**values))  # type: ignore[call-arg]
        if created:
            asyncio.run(created.aclose())
        return created and created.provider

    monkeypatch.delenv("PAYMENTS_SIMULATED")
    assert links() is None  # Nobody can pay for free by accident.
    assert links(razorpay_key_id="", razorpay_key_secret="") is None
    assert links(razorpay_key_id="rzp_test_a", razorpay_key_secret="b") == "RAZORPAY_TEST"
    assert links(razorpay_key_id="rzp_live_a", razorpay_key_secret="b") == "RAZORPAY_LIVE"
    for wrong in (
        {"razorpay_key_id": "rzp_test_a"},
        {"environment": "production", "payments_simulated": "true"},
    ):
        with pytest.raises(ValidationError):
            links(**wrong)
