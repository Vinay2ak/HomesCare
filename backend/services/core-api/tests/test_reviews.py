import json
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app.models import QuoteItem, Verdict
from app.services.quote_rules import ReviewFlag, find_flags, overall, require_fair_wording, suggest
from app.services.review_hours import review_due_at
from homecare_shared.auth import CurrentUser, create_access_token
from homecare_shared.dev_tokens import DEV_USERS
from homecare_shared.exceptions import AppError
from tests.test_domain import OWNER, STRANGER, Json, asset, error, home, ok  # noqa: F401
from tests.test_quotes import CONSENT, DETAILS, INTERNAL, LINES, add_file, run_sql

TOKENS = {user.role: create_access_token(user) for user in DEV_USERS}
REVIEWER = {"Authorization": f"Bearer {TOKENS['reviewer']}"}
# Admins may review too, so this one plays the second reviewer.
OTHER = {"Authorization": f"Bearer {TOKENS['admin']}"}
TECHNICIAN = {"Authorization": f"Bearer {TOKENS['technician']}"}
LEAK = {
    "verdict": "LEAK_TEST_FIRST", "reason": "Gas does not get used up, so there may be a leak.",
}
FAIR = {"verdict": "FAIR"}
TEXT = {"reason": "The gas price depends on a leak.", "ask": "Where is the leak?"}


@pytest.fixture
def send(client: TestClient, home: Json, asset: Json) -> Callable[..., Json]:  # noqa: F811
    """Takes a quote from the family's start, or a new link, to the reviewers' queue."""

    def run(lines: list[Json] = LINES, quote: Json | None = None, photos: bool = True) -> Json:
        if quote is None:
            body = {"home_id": home["id"], "asset_id": asset["id"]} | DETAILS
            quote = ok(client.post("/quote-checks", json=body, headers=OWNER), 201)
        key = uuid4().hex + "x" * 11
        ok(client.post(f"/quote-link/{quote['link_token']}/start", json={"device_key": key, "consent": CONSENT}))
        if photos:
            add_file(client, quote)
            add_file(client, quote, "GAUGE_PHOTO", "0421")
        ok(client.post(f"/quote-upload/{key}/send", json={"lines": lines}))
        return ok(client.get(f"/quote-checks/{quote['id']}", headers=OWNER))

    return run


def claim(client: TestClient, quote: Json, who: Json = REVIEWER, **body: Any) -> Any:
    return client.post(f"/reviews/{quote['id']}/claim", json=body, headers=who)


def judge(
    client: TestClient, quote: Json, *judgements: Json, who: Json = REVIEWER, **extra: Any
) -> Any:
    lines = [
        {"line_id": line["id"]} | judgement
        for line, judgement in zip(quote["lines"], judgements, strict=True)
    ]
    body = {"lines": lines} | TEXT | extra
    return client.post(f"/reviews/{quote['id']}/verdict", json=body, headers=who)


def decide(client: TestClient, quote: Json, decision: str, who: Json = OWNER) -> Any:
    url = f"/quote-checks/{quote['id']}/decision"
    return client.post(url, json={"decision": decision}, headers=who)


def events(client: TestClient, quote: Json) -> list[str]:
    sql = "SELECT event_type FROM quote_events WHERE quote_check_id = :id ORDER BY occurred_at"
    return [row[0] for row in run_sql(client, sql, id=quote["id"])]


# --- Rules ---------------------------------------------------------------------


@pytest.mark.parametrize(
    ("sent", "due"),
    [  # Both in UTC. India is 5:30 ahead, so 9am to 9pm is 03:30 to 15:30.
        ("2026-12-13T06:00", "2026-12-13T06:30"),
        ("2026-12-13T01:00", "2026-12-13T04:00"),  # Before opening.
        ("2026-12-13T15:00", "2026-12-13T15:30"),  # Just in time.
        ("2026-12-13T15:10", "2026-12-14T03:40"),  # 20 minutes today, 10 tomorrow.
        ("2026-12-13T15:30", "2026-12-14T04:00"),  # At closing.
        ("2026-12-13T20:00", "2026-12-14T04:00"),  # After midnight in India.
    ],
)
def test_review_hours(sent: str, due: str) -> None:
    at = lambda text: datetime.fromisoformat(text).replace(tzinfo=UTC)  # noqa: E731
    assert review_due_at(at(sent)) == at(due)


def test_gas_rules() -> None:
    gas, brazing, motor = (
        QuoteItem.GAS_REFILL_R22, QuoteItem.LEAK_FIX_BRAZING, QuoteItem.FAN_MOTOR,
    )

    def flags(*items: QuoteItem, gauge: bool = True, again: bool = False) -> list[ReviewFlag]:
        return find_flags(items, has_gauge_photo=gauge, had_gas_recently=again)

    assert flags(gas) == [ReviewFlag.GAS_WITHOUT_LEAK_WORK]
    assert flags(gas, brazing) == []
    assert flags(gas, brazing, again=True) == [ReviewFlag.GAS_AGAIN_SOON]
    assert flags(motor, again=True) == [ReviewFlag.GAS_AGAIN_SOON]
    assert suggest(motor, 1, flags(motor, again=True), None) is None
    assert flags(motor, gauge=False) == [ReviewFlag.NO_GAUGE_PHOTO]

    assert suggest(gas, 1, flags(gas), None) is Verdict.LEAK_TEST_FIRST
    assert suggest(gas, 1, flags(gas, brazing, gauge=False), None) is Verdict.GAUGE_PHOTO_FIRST
    assert suggest(gas, 1, flags(gas, brazing), None) is None
    assert suggest(motor, 1, flags(motor, gauge=False), None) is None
    assert overall([Verdict.FAIR, Verdict.OVERPRICED, Verdict.LEAK_TEST_FIRST]) == "LEAK_TEST_FIRST"
    assert overall([Verdict.FAIR, Verdict.UNCLEAR]) == "UNCLEAR"


@pytest.mark.parametrize("text", ["He is a FRAUD", "cheating you", "yeh chor hai", "यह धोखा है"])
def test_wording_is_about_the_quote(text: str) -> None:
    with pytest.raises(AppError, match="not the person"):
        require_fair_wording(None, text)


def test_ordinary_wording_passes() -> None:
    require_fair_wording("The pipe is lying on the floor. Ask about a second anchor.", None)


# --- The queue -----------------------------------------------------------------


def test_who_may_review(client: TestClient, send: Callable[..., Json], quote_waiting: Json) -> None:
    quote = send()
    url = f"/reviews/{quote['id']}"
    for outsider in (OWNER, TECHNICIAN):
        assert client.get("/reviews", headers=outsider).status_code == 403
        assert client.get(url, headers=outsider).status_code == 403
        assert claim(client, quote, outsider).status_code == 403
    assert client.get(url).status_code == 401
    gone = CurrentUser(user_id=uuid4(), role="reviewer", phone="+910000000999")
    headers = {"Authorization": f"Bearer {create_access_token(gone)}"}
    assert client.get(url, headers=headers).status_code == 401
    # Not sent yet, so there is nothing to see.
    assert client.get(f"/reviews/{quote_waiting['id']}", headers=REVIEWER).status_code == 404


@pytest.fixture
def quote_waiting(client: TestClient, home: Json, asset: Json) -> Json:  # noqa: F811
    body = {"home_id": home["id"], "asset_id": asset["id"]} | DETAILS
    return ok(client.post("/quote-checks", json=body, headers=OWNER), 201)


def test_a_reviewer_sees_the_quote_but_not_the_family(
    client: TestClient, send: Callable[..., Json]
) -> None:
    quote = send()
    response = client.get(f"/reviews/{quote['id']}", headers=REVIEWER)
    review = ok(response)
    assert (review["status"], review["purchase_year"]) == ("UPLOADED", 2021)
    assert review["flags"] == ["GAS_WITHOUT_LEAK_WORK"]
    assert len(review["files"]) == 2
    for secret in ("Secret Lane", "+91", "link_token", "home_id", "SN-1"):
        assert secret not in response.text

    queue = ok(client.get("/reviews?limit=100", headers=REVIEWER))["items"]
    assert quote["id"] in [item["id"] for item in queue]
    due = [item["review_due_at"] for item in queue]
    assert due == sorted(due)


def test_one_reviewer_at_a_time(client: TestClient, send: Callable[..., Json]) -> None:
    quote = send()
    assert error(judge(client, quote, LEAK, FAIR)) == (409, "INVALID_QUOTE_STATUS")
    assert ok(claim(client, quote))["is_mine"] is True
    ok(claim(client, quote))  # Opening it again changes nothing.
    assert error(claim(client, quote, OTHER)) == (409, "REVIEW_TAKEN")
    assert error(judge(client, quote, LEAK, FAIR, who=OTHER)) == (409, "REVIEW_TAKEN")
    assert ok(claim(client, quote, OTHER, take_over=True))["status"] == "IN_REVIEW"
    assert error(judge(client, quote, LEAK, FAIR)) == (409, "REVIEW_TAKEN")
    ok(judge(client, quote, LEAK, FAIR, who=OTHER))
    assert error(claim(client, quote, take_over=True)) == (409, "INVALID_QUOTE_STATUS")
    assert events(client, quote)[-3:] == ["REVIEW_STARTED", "REVIEW_STARTED", "VERDICT_GIVEN"]


# --- The verdict -----------------------------------------------------------------


def test_verdict_reaches_the_family(client: TestClient, send: Callable[..., Json]) -> None:
    quote = send()
    assert quote["review_due_at"] and quote["verdict"] is None
    ok(claim(client, quote))
    over = {
        "verdict": "OVERPRICED", "fair_min_paise": 40000, "fair_max_paise": 70000,
        "reason": "Three feet of pipe costs less.",
    }
    review = ok(judge(client, quote, LEAK, over, note="Check the price of pipe again"))
    assert (review["result"], review["verdict"]["source"]) == ("LEAK_TEST_FIRST", "BOTH")

    seen = client.get(f"/quote-checks/{quote['id']}", headers=OWNER)
    detail = ok(seen)
    assert (detail["status"], detail["result"]) == ("VERDICT_READY", "LEAK_TEST_FIRST")
    assert detail["verdict"]["ask"] == TEXT["ask"]
    assert [line["verdict"] for line in detail["lines"]] == ["LEAK_TEST_FIRST", "OVERPRICED"]
    assert detail["lines"][1]["fair_max_paise"] == 70000
    assert "Check the price" not in seen.text and "reviewer_name" not in seen.text
    listed = ok(client.get("/quote-checks", headers=OWNER))["items"][0]
    assert (listed["id"], listed["result"]) == (quote["id"], "LEAK_TEST_FIRST")
    done = ok(client.get("/reviews?done=true", headers=REVIEWER))["items"]
    assert done[0]["id"] == quote["id"]
    assert error(judge(client, quote, LEAK, over)) == (409, "INVALID_QUOTE_STATUS")

    stream = client.portal.call(client.app.state.redis.xrange, "quote.events")  # type: ignore
    sent = [json.loads(fields["data"]) for _, fields in stream]
    assert [(e["event_type"], e["quote_check_id"]) for e in sent] == [
        ("quote.sent", quote["id"]), ("quote.verdict_ready", quote["id"]),
    ]


def test_a_reviewer_may_overrule_the_rules(client: TestClient, send: Callable[..., Json]) -> None:
    quote = send()
    ok(claim(client, quote))
    review = ok(judge(client, quote, FAIR, FAIR, ask=None))
    assert (review["result"], review["verdict"]["source"]) == ("FAIR", "REVIEWER")


def test_refused_verdicts(client: TestClient, send: Callable[..., Json]) -> None:
    quote = send()
    ok(claim(client, quote))
    over = {"verdict": "OVERPRICED", "reason": "Costly"}
    for bad in (
        over,
        over | {"fair_min_paise": 2, "fair_max_paise": 1},
        FAIR | {"fair_min_paise": 1, "fair_max_paise": 2},
        {"verdict": "LEAK_TEST_FIRST"},
        {"verdict": "FRAUD", "reason": "x"},
    ):
        assert judge(client, quote, FAIR, bad).status_code == 422
    above = over | {"fair_min_paise": 1, "fair_max_paise": 120050}
    assert error(judge(client, quote, FAIR, above)) == (422, "FAIR_RANGE_TOO_HIGH")
    assert error(judge(client, quote, LEAK, FAIR, ask=None)) == (422, "ASK_NEEDED")
    assert error(judge(client, quote, LEAK, FAIR, reason="A scam")) == (422, "ABOUT_A_PERSON")
    assert error(judge(client, quote, LEAK, FAIR, lines=[])) == (422, "LINES_DO_NOT_MATCH")
    twice = [{"line_id": quote["lines"][0]["id"]} | FAIR] * 2
    assert error(judge(client, quote, LEAK, FAIR, lines=twice)) == (422, "LINES_DO_NOT_MATCH")
    # Nothing of a refused verdict is kept.
    detail = ok(client.get(f"/quote-checks/{quote['id']}", headers=OWNER))
    assert [line["verdict"] for line in detail["lines"]] == [None, None]


def test_items_read_from_the_photo(client: TestClient, send: Callable[..., Json]) -> None:
    quote = send(lines=[])
    ok(claim(client, quote))
    assert error(judge(client, quote)) == (422, "NO_LINES")
    gas = {"item": "gas_refill_R32", "amount_paise": 280000} | LEAK
    review = ok(judge(client, quote, added_lines=[gas]))
    [line] = review["lines"]
    assert (line["added_by_reviewer"], line["amount_paise"]) == (True, 280000)
    assert (review["result"], review["verdict"]["source"]) == ("LEAK_TEST_FIRST", "BOTH")


# --- The family's answer ---------------------------------------------------------


@pytest.fixture
def judged(client: TestClient, send: Callable[..., Json]) -> Json:
    quote = send()
    ok(claim(client, quote))
    ok(judge(client, quote, LEAK, FAIR))
    return quote


@pytest.mark.parametrize(("decision", "status"), [("APPROVE", "APPROVED"), ("REJECT", "REJECTED")])
def test_final_answers(client: TestClient, judged: Json, decision: str, status: str) -> None:
    assert decide(client, judged, decision, STRANGER).status_code == 404
    answered = ok(decide(client, judged, decision))
    assert (answered["status"], answered["next_version_id"]) == (status, None)
    assert answered["decided_at"]
    for again in ("APPROVE", "REVISE", "REJECT"):
        assert error(decide(client, judged, again)) == (409, "INVALID_QUOTE_STATUS")
    assert events(client, judged)[-1] == status


def test_no_answer_before_the_verdict(client: TestClient, send: Callable[..., Json]) -> None:
    quote = send()
    assert error(decide(client, quote, "APPROVE")) == (409, "INVALID_QUOTE_STATUS")


def test_a_new_quote_after_a_revision(
    client: TestClient, judged: Json, send: Callable[..., Json]
) -> None:
    answered = ok(decide(client, judged, "REVISE"))
    assert answered["status"] == "REVISION_REQUESTED"
    revised = ok(client.get(f"/quote-checks/{answered['next_version_id']}", headers=OWNER))
    assert (revised["status"], revised["revision_of_id"]) == ("LINK_SENT", judged["id"])
    assert revised["link_token"] != judged["link_token"]
    listed = ok(client.get("/quote-checks?limit=100", headers=OWNER))["items"]
    assert revised["id"] in [q["id"] for q in listed]
    assert judged["id"] not in [q["id"] for q in listed]

    # The technician is told what to answer. The earlier photo of the gauge still counts.
    key = uuid4().hex + "z" * 11
    started = client.post(f"/quote-link/{revised['link_token']}/start", json={"device_key": key, "consent": CONSENT})
    assert ok(started)["asked"] == TEXT["ask"]
    fixed = [LINES[0], {"item": "leak_fix_brazing", "amount_paise": 90000}]
    ok(client.post(f"/quote-upload/{key}/send", json={"lines": fixed}))
    review = ok(client.get(f"/reviews/{revised['id']}", headers=REVIEWER))
    assert (review["flags"], review["asked"]) == ([], TEXT["ask"])


def test_gas_twice_in_half_a_year(
    client: TestClient, judged: Json, send: Callable[..., Json]
) -> None:
    ok(decide(client, judged, "APPROVE"))
    fixed = [LINES[0], {"item": "leak_fix_brazing", "amount_paise": 90000}]
    again = send(lines=fixed)
    url = f"/reviews/{again['id']}"
    assert ok(client.get(url, headers=REVIEWER))["flags"] == ["GAS_AGAIN_SOON"]
    run_sql(
        client,
        "UPDATE quote_checks SET sent_at = sent_at - interval '181 days' WHERE id = :id",
        id=judged["id"],
    )
    assert ok(client.get(url, headers=REVIEWER))["flags"] == []


def test_notification_context(client: TestClient, judged: Json) -> None:
    url = f"/internal/quote-checks/{judged['id']}/notification-context"
    assert client.get(url).status_code == 401
    context = ok(client.get(url, headers=INTERNAL))
    assert context["appliance"] == "Voltas 1.5 ton split AC"
    assert (context["status"], context["result"]) == ("VERDICT_READY", "LEAK_TEST_FIRST")
    assert "+910000000005" in [reviewer["phone"] for reviewer in context["reviewers"]]
