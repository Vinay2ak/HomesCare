from collections.abc import Callable
from typing import Any
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.services.consents import NOTICE_VERSION
from tests.test_domain import OWNER, STRANGER, Json, asset, error, home, ok  # noqa: F401

INTERNAL = {"X-Internal-Service-Key": "test-internal-key-0123456789abcdef01234"}
# What the person in the home agrees to on the link page.
CONSENT: Json = {"notice_version": NOTICE_VERSION, "language": "hi"}
DETAILS: Json = {"ac_type": "SPLIT", "tonnage": 1.5, "is_inverter": True, "purchase_year": 2021}
LINES = [
    {"item": "gas_refill_R32", "amount_paise": 350000},
    {"item": "other", "description": "Copper pipe", "amount_paise": 120050},
]


@pytest.fixture
def phone() -> str:
    return uuid4().hex + "x" * 11


@pytest.fixture
def quote(client: TestClient, home: Json, asset: Json) -> Json:  # noqa: F811
    body = {"home_id": home["id"], "asset_id": asset["id"]} | DETAILS
    return ok(client.post("/quote-checks", json=body, headers=OWNER), 201)


@pytest.fixture
def start(client: TestClient) -> Callable[..., Any]:
    return lambda quote, key: client.post(
        f"/quote-link/{quote['link_token']}/start", json={"device_key": key, "consent": CONSENT}
    )


def add_file(client: TestClient, quote: Json, purpose: str = "QUOTE_PHOTO", code: str | None = None) -> str:
    body = {"id": str(uuid4()), "purpose": purpose, "capture_code": code}
    url = f"/internal/quote-checks/{quote['id']}/files"
    assert client.put(url, json=body, headers=INTERNAL).status_code == 204
    return body["id"]


def run_sql(client: TestClient, sql: str, **params: Any) -> list[Any]:
    async def run() -> list[Any]:
        async with client.app.state.engine.begin() as connection:  # type: ignore[attr-defined]
            result = await connection.execute(text(sql), params)
            return list(result) if result.returns_rows else []

    return client.portal.call(run)  # type: ignore[union-attr]


def test_create_saves_the_ac_details(client: TestClient, home: Json, quote: Json) -> None:  # noqa: F811
    assert quote["status"] == "LINK_SENT"
    saved = ok(client.get(f"/homes/{home['id']}", headers=OWNER))["assets"][0]
    assert {key: saved[key] for key in DETAILS} == DETAILS
    listed = ok(client.get(f"/quote-checks?home_id={home['id']}", headers=OWNER))
    assert [item["id"] for item in listed["items"]] == [quote["id"]]
    assert "link_token" not in listed["items"][0]


def test_only_an_ac_of_this_home(client: TestClient, home: Json) -> None:  # noqa: F811
    geyser = ok(
        client.post(f"/homes/{home['id']}/assets", json={"category": "GEYSER"}, headers=OWNER), 201
    )
    body = {"home_id": home["id"], "asset_id": geyser["id"]} | DETAILS
    assert error(client.post("/quote-checks", json=body, headers=OWNER)) == (422, "NOT_AN_AC")
    body["asset_id"] = str(uuid4())
    assert client.post("/quote-checks", json=body, headers=OWNER).status_code == 404


def test_a_stranger_finds_nothing(client: TestClient, home: Json, quote: Json) -> None:  # noqa: F811
    url = f"/quote-checks/{quote['id']}"
    assert client.get(url, headers=STRANGER).status_code == 404
    assert client.post(f"{url}/link", headers=STRANGER).status_code == 404
    assert ok(client.get("/quote-checks", headers=STRANGER))["total"] == 0
    assert client.get(url).status_code == 401


def test_link_belongs_to_the_first_phone(
    client: TestClient, quote: Json, phone: str, start: Callable[..., Any]
) -> None:
    link = f"/quote-link/{quote['link_token']}"
    preview = client.get(link)
    assert ok(preview)["brand"] == "Voltas"
    assert "Secret Lane" not in preview.text and "SN-1" not in preview.text
    ok(client.get(link))  # Looking does not claim it.

    ok(start(quote, phone))
    ok(start(quote, phone))  # The first answer may have been lost.
    assert error(start(quote, uuid4().hex + "y" * 11)) == (409, "LINK_USED")
    assert error(client.get(link)) == (409, "LINK_USED")
    assert client.get(f"/quote-upload/{uuid4().hex}").status_code == 404
    assert client.get(f"/quote-link/{uuid4().hex}").status_code == 404


def test_a_new_link_ends_the_old_one(
    client: TestClient, quote: Json, phone: str, start: Callable[..., Any]
) -> None:
    ok(start(quote, phone))
    renewed = ok(client.post(f"/quote-checks/{quote['id']}/link", headers=OWNER))
    assert renewed["link_token"] != quote["link_token"]
    assert renewed["opened_at"] is None
    assert client.get(f"/quote-upload/{phone}").status_code == 404
    assert client.get(f"/quote-link/{quote['link_token']}").status_code == 404
    ok(start(renewed, phone))


def test_link_expires(
    client: TestClient, quote: Json, phone: str, start: Callable[..., Any]
) -> None:
    ok(start(quote, phone))
    run_sql(
        client,
        "UPDATE quote_checks SET link_expires_at = now() - interval '1 second' WHERE id = :id",
        id=quote["id"],
    )
    expired = (410, "LINK_EXPIRED")
    assert error(client.get(f"/quote-upload/{phone}")) == expired
    assert error(client.post(f"/quote-upload/{phone}/send", json={"lines": LINES})) == expired
    resolve = client.post(
        "/internal/quote-uploads/resolve", json={"device_key": phone}, headers=INTERNAL
    )
    assert error(resolve) == expired


def test_send(
    client: TestClient, quote: Json, phone: str, start: Callable[..., Any]
) -> None:
    ok(start(quote, phone))
    send = f"/quote-upload/{phone}/send"
    add_file(client, quote, "GAUGE_PHOTO")
    assert error(client.post(send, json={"lines": []})) == (422, "QUOTE_EMPTY")
    for bad in (
        {"item": "other", "amount_paise": 100},
        {"item": "capacitor", "amount_paise": 0},
        {"item": "capacitor", "amount_paise": 100.5},
        {"item": "magic", "amount_paise": 100},
    ):
        assert client.post(send, json={"lines": [bad]}).status_code == 422

    live = add_file(client, quote, "GAUGE_PHOTO", "0421")  # Replaces the first one.
    assert ok(client.post(send, json={"lines": LINES}))["status"] == "UPLOADED"
    detail = ok(client.get(f"/quote-checks/{quote['id']}", headers=OWNER))
    assert [line["amount_paise"] for line in detail["lines"]] == [350000, 120050]
    [gauge] = detail["files"]
    assert (gauge["id"], gauge["is_live"], gauge["capture_code"]) == (live, True, "0421")

    # Nothing changes after that, and only this phone still sees the page.
    closed = (409, "INVALID_QUOTE_STATUS")
    assert error(client.post(send, json={"lines": LINES})) == closed
    assert error(client.post(f"/quote-checks/{quote['id']}/link", headers=OWNER)) == closed
    files = f"/internal/quote-checks/{quote['id']}/files"
    body = {"id": str(uuid4()), "purpose": "QUOTE_PHOTO", "capture_code": None}
    assert error(client.put(files, json=body, headers=INTERNAL)) == closed
    assert error(client.delete(f"{files}/{live}", headers=INTERNAL)) == closed
    assert ok(client.get(f"/quote-upload/{phone}"))["status"] == "UPLOADED"

    events = run_sql(
        client,
        "SELECT event_type FROM quote_events WHERE quote_check_id = :id ORDER BY occurred_at",
        id=quote["id"],
    )
    assert [row[0] for row in events] == ["CREATED", "LINK_OPENED", "QUOTE_SENT"]


def test_a_photo_alone_is_enough(
    client: TestClient, quote: Json, phone: str, start: Callable[..., Any]
) -> None:
    ok(start(quote, phone))
    add_file(client, quote)
    assert ok(client.post(f"/quote-upload/{phone}/send", json={}))["status"] == "UPLOADED"


def test_internal_routes_need_the_service_key(client: TestClient, quote: Json) -> None:
    url = f"/internal/quote-checks/{quote['id']}/files/{uuid4()}"
    assert client.delete(url).status_code == 401
    assert client.delete(url, headers=INTERNAL).status_code == 204


def test_database_checks_the_ac_type(client: TestClient, asset: Json) -> None:  # noqa: F811
    with pytest.raises(Exception, match="ac_type"):
        run_sql(client, "UPDATE assets SET ac_type = 'TOWER' WHERE id = :id", id=asset["id"])
