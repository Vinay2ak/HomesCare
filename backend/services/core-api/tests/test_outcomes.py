from collections.abc import Callable
from typing import Any
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from tests.test_domain import OWNER, STRANGER, Json, asset, error, home, ok  # noqa: F401
from tests.test_payments import CAPACITOR, approve, fee, read, simulate  # noqa: F401
from tests.test_quotes import CONSENT, run_sql
from tests.test_reviews import (  # noqa: F401
    FAIR,
    OTHER,
    REVIEWER,
    claim,
    decide,
    events,
    judge,
    send,
)

GONE = (409, "INVALID_QUOTE_STATUS")


def outcome(
    client: TestClient, quote: Json, paid: int, is_fixed: bool = True, who: Json = OWNER
) -> Any:
    body = {"final_amount_paise": paid, "is_fixed": is_fixed}
    return client.post(f"/quote-checks/{quote['id']}/outcome", json=body, headers=who)


def close(client: TestClient, quote: Json) -> Any:
    return client.post(f"/quote-checks/{quote['id']}/close", headers=OWNER)


def book(client: TestClient, quote: Json) -> list[tuple[Any, ...]]:
    sql = "SELECT final_amount_paise, status FROM price_points WHERE quote_check_id = :id"
    return [tuple(row) for row in run_sql(client, sql, id=quote["id"])]


@pytest.fixture
def pay(client: TestClient, approve: Callable[..., Json]) -> Callable[..., Json]:  # noqa: F811
    def run(*args: Any) -> Json:
        quote = approve(*args)
        ok(simulate(client, ok(fee(client, quote))))
        return read(client, quote)

    return run


def test_a_fixed_fault_closes_the_check(client: TestClient, pay: Callable[..., Json]) -> None:
    quote = pay()
    assert outcome(client, quote, 60000, who=STRANGER).status_code == 404
    assert outcome(client, quote, -1).status_code == 422
    done = ok(outcome(client, quote, 60000))
    assert done["status"] == "CLOSED"
    assert done["outcome"]["original_amount_paise"] == done["outcome"]["final_amount_paise"]
    assert events(client, quote)[-3:] == ["PAID", "OUTCOME_RECORDED", "CLOSED"]
    assert book(client, quote) == [(60000, "WAITING")]
    assert error(outcome(client, quote, 1)) == GONE
    assert error(close(client, quote)) == GONE

    home_now = ok(client.get(f"/homes/{quote['home_id']}", headers=OWNER))
    assert home_now["assets"][0]["health_status"] == "HEALTHY"
    assert home_now["assets"][0]["last_serviced_at"]


def test_a_fault_that_is_not_fixed_stays_open(
    client: TestClient, pay: Callable[..., Json]
) -> None:
    quote = pay()
    assert error(close(client, quote)) == GONE
    assert ok(outcome(client, quote, 0, is_fixed=False))["status"] == "OUTCOME_RECORDED"
    assert book(client, quote) == [(None, "WAITING")]
    assert ok(outcome(client, quote, 50000))["status"] == "CLOSED"

    other = pay()
    ok(outcome(client, other, 0, is_fixed=False))
    closed = ok(close(client, other))
    assert (closed["status"], closed["outcome"]["is_fixed"]) == ("CLOSED", False)


def test_no_outcome_before_the_fee(
    client: TestClient, approve: Callable[..., Json]  # noqa: F811
) -> None:
    assert error(outcome(client, approve(), 60000)) == GONE


def test_the_price_book_learns_what_was_paid(
    client: TestClient, pay: Callable[..., Json]
) -> None:
    """Another price than the admin had let in is looked at again."""
    quote = pay()
    run_sql(
        client, "UPDATE price_points SET status = 'IN_USE' WHERE quote_check_id = :id", id=quote["id"]
    )
    ok(outcome(client, quote, 45000))
    assert book(client, quote) == [(45000, "WAITING")]

    # With several items nobody knows which of them became cheaper.
    two = pay([*CAPACITOR, {"item": "visit_fee", "amount_paise": 30000}])
    ok(outcome(client, two, 80000))
    assert book(client, two) == [(None, "WAITING")] * 2


def test_the_technicians_upi_id(client: TestClient, send: Callable[..., Json]) -> None:  # noqa: F811
    quote = send(CAPACITOR)
    assert quote["technician_upi_id"] is None
    body = {"home_id": quote["home_id"], "asset_id": None}
    sql = "SELECT asset_id FROM quote_checks WHERE id = :id"
    [(body["asset_id"],)] = run_sql(client, sql, id=quote["id"])
    body |= {"ac_type": "SPLIT", "tonnage": 1, "is_inverter": False, "purchase_year": 2020}
    body["asset_id"] = str(body["asset_id"])
    new = ok(client.post("/quote-checks", json=body, headers=OWNER), 201)
    key = uuid4().hex + "z" * 11
    ok(client.post(f"/quote-link/{new['link_token']}/start", json={"device_key": key, "consent": CONSENT}))
    url = f"/quote-upload/{key}/send"
    for wrong in ("ravi", "ravi@", "ravi@ok bank", "ravi@example.com", "a&am=1@upi"):
        assert client.post(url, json={"lines": CAPACITOR, "upi_id": wrong}).status_code == 422
    sent = client.post(url, json={"lines": CAPACITOR, "upi_id": " ravi.ac-1@okaxis "})
    assert "upi" not in ok(sent)
    assert read(client, new)["technician_upi_id"] == "ravi.ac-1@okaxis"
    review = client.get(f"/reviews/{new['id']}", headers=REVIEWER)
    assert "okaxis" not in review.text


def metrics(client: TestClient) -> Json:
    return ok(client.get("/metrics?days=7", headers=OTHER))


def test_metrics(
    client: TestClient,
    send: Callable[..., Json],  # noqa: F811
    pay: Callable[..., Json],
) -> None:
    for who in (OWNER, REVIEWER):
        assert client.get("/metrics", headers=who).status_code == 403
    before = metrics(client)
    assert len(before["paid_per_day"]) == 7

    # Asked ₹900, then ₹600 in a second quote, and ₹550 paid in the end.
    dear = send([{"item": "capacitor", "amount_paise": 90000}])
    ok(claim(client, dear))
    ok(judge(client, dear, {
        "verdict": "OVERPRICED", "fair_min_paise": 40000, "fair_max_paise": 60000, "reason": "Less.",
    }))
    revised = ok(decide(client, dear, "REVISE"))
    second = ok(client.get(f"/quote-checks/{revised['next_version_id']}", headers=OWNER))
    quote = pay(CAPACITOR, second)
    done = ok(outcome(client, quote, 55000))
    assert done["outcome"]["original_amount_paise"] == 90000
    ok(outcome(client, pay(), 60000))  # Nothing changed for this one.
    ok(outcome(client, pay(), 0, is_fixed=False))  # Not finished, so it saved nothing yet.

    after = metrics(client)
    grew = {
        name: after[name] - before[name]
        for name in after
        if isinstance(after[name], int) and name != "median_verdict_minutes"
    }
    assert grew == {
        "paid_by_plan": 0, "plans_sold": 0, "income_paise": 3 * 14900,
        "approved": 3, "revised": 1, "rejected": 0,
        "finished": 2, "changed": 1, "saved_paise": 35000,
        "verdicts": 4, "verdicts_on_time": 4,
        "suggested_items": grew["suggested_items"], "agreed_items": grew["agreed_items"],
    }
    today = after["paid_per_day"][-1]["count"] - before["paid_per_day"][-1]["count"]
    assert today == 3
    assert after["median_verdict_minutes"] == 0
