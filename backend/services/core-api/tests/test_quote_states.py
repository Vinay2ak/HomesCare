"""Every step of a quote check, tried in every status. Only the right ones may work."""

from collections.abc import Callable
from typing import Any
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app.models import QuoteStatus as S
from tests.test_domain import OWNER, Json, asset, home, ok  # noqa: F401
from tests.test_quotes import CONSENT, run_sql
from tests.test_reviews import FAIR, REVIEWER, send  # noqa: F401


def _review(quote: Json) -> Json:
    lines = [{"line_id": line["id"]} | FAIR for line in quote["lines"]]
    return {"lines": lines, "reason": "The price is usual."}


# The step, how to take it, and where it is allowed. "link" uses the link, "own" the account.
STEPS: dict[str, tuple[str, str, Callable[[Json], Json | None], set[S]]] = {
    "renew the link": ("own", "/link", lambda _: None, {S.LINK_SENT}),
    "start": ("link", "/start", lambda _: None, {S.LINK_SENT}),
    "send": (
        "phone", "/send",
        lambda _: {"lines": [{"item": "capacitor", "amount_paise": 1}]}, {S.LINK_SENT},
    ),
    "claim": ("review", "/claim", lambda _: {}, {S.UPLOADED, S.IN_REVIEW}),
    "verdict": ("review", "/verdict", _review, {S.IN_REVIEW}),
    "approve": ("own", "/decision", lambda _: {"decision": "APPROVE"}, {S.VERDICT_READY}),
    "revise": ("own", "/decision", lambda _: {"decision": "REVISE"}, {S.VERDICT_READY}),
    "reject": ("own", "/decision", lambda _: {"decision": "REJECT"}, {S.VERDICT_READY}),
    "pay": ("own", "/fee", lambda _: {"kind": "CHECK"}, {S.APPROVED}),
    "use the plan": ("own", "/use-plan", lambda _: None, {S.APPROVED}),
    "outcome": (
        "own", "/outcome",
        lambda _: {"final_amount_paise": 1, "is_fixed": True}, {S.PAID, S.OUTCOME_RECORDED},
    ),
    "close": ("own", "/close", lambda _: None, {S.OUTCOME_RECORDED}),
}


@pytest.mark.parametrize("step", STEPS)
def test_a_step_in_the_wrong_status(
    client: TestClient, send: Callable[..., Json], step: str  # noqa: F811
) -> None:
    door, path, body, allowed = STEPS[step]
    quote = send()
    key = uuid4().hex + "z" * 11
    key_hash = run_sql(
        client,
        "UPDATE quote_checks SET device_key_hash = encode(sha256(convert_to(:key, 'UTF8')), 'hex'), "
        "reviewer_id = '00000000-0000-0000-0000-000000000005' WHERE id = :id "
        "RETURNING device_key_hash",
        key=key, id=quote["id"],
    )
    assert key_hash
    base, headers = {
        "own": (f"/quote-checks/{quote['id']}", OWNER),
        "review": (f"/reviews/{quote['id']}", REVIEWER),
        "link": (f"/quote-link/{quote['link_token']}", None),
        "phone": (f"/quote-upload/{key}", None),
    }[door]
    details = body(quote)
    if step == "start":
        details = {"device_key": key, "consent": CONSENT}

    for status in S:
        if status in allowed:
            continue
        run_sql(client, "UPDATE quote_checks SET status = :s WHERE id = :id",
                s=status, id=quote["id"])
        before = _state(client, quote)
        response = client.post(base + path, json=details, headers=headers)
        # Reviewers are not told of a quote that was not sent yet.
        hidden = door == "review" and status is S.LINK_SENT
        expected = (404, "NOT_FOUND") if hidden else (409, "INVALID_QUOTE_STATUS")
        got = response.status_code, response.json()["error_code"]
        assert got == expected, f"{step} in {status}: {response.text}"
        assert _state(client, quote) == before, f"{step} in {status} changed something"


def _state(client: TestClient, quote: Json) -> Any:
    sql = (
        "SELECT (SELECT quote_checks::text FROM quote_checks WHERE id = :id), "
        "(SELECT count(*) FROM quote_events WHERE quote_check_id = :id), "
        "(SELECT count(*) FROM payments WHERE quote_check_id = :id), "
        "(SELECT count(*) FROM quote_checks WHERE revision_of_id = :id)"
    )
    return tuple(run_sql(client, sql, id=quote["id"])[0])
