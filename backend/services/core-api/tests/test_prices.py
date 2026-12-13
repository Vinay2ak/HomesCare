"""The amounts here are made up for the arithmetic. None of them is in the app."""

from collections.abc import Callable
from datetime import timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.services.places import find_city, find_state
from app.services.price_book import today_in_india
from app.services.price_import import read_price_file
from tests.test_domain import OWNER, Json, asset, error, home, ok  # noqa: F401
from tests.test_quotes import run_sql
from tests.test_reviews import LEAK, REVIEWER, claim, decide, judge, send  # noqa: F401
from tests.test_reviews import OTHER as ADMIN

HEADING = "item_code,quoted_amount,city,date,state,tonnage,final_amount"


@pytest.fixture(autouse=True)
def empty_book(client: TestClient) -> None:
    run_sql(client, "DELETE FROM price_points")


def load(client: TestClient, *rows: str, check_only: bool = False, heading: str = HEADING) -> Any:
    body = {"csv": "\n".join([heading, *rows]), "check_only": check_only}
    return client.post("/price-book/import", json=body, headers=ADMIN)


def book(client: TestClient, city: str | None = None) -> Json:
    return ok(client.get("/price-book", params={"city": city} if city else {}, headers=ADMIN))


def short(found: Json) -> tuple[Any, ...]:
    names = ("item", "level", "place", "count", "low_paise", "median_paise", "high_paise")
    return tuple(found[name] for name in names)


# --- Places ----------------------------------------------------------------------


@pytest.mark.parametrize(
    ("typed", "found"),
    [
        (" navi-mumbai", ("Navi Mumbai", "Maharashtra")),
        ("BANGALORE", ("Bengaluru", "Karnataka")),
        ("new  delhi", ("Delhi", "Delhi")),
        ("small  town", ("Small Town", None)),
    ],
)
def test_cities(typed: str, found: tuple[str, str | None]) -> None:
    assert find_city(typed) == found


def test_states() -> None:
    assert find_state("tamilnadu") == "Tamil Nadu"
    assert find_state("Jammu & Kashmir") == "Jammu and Kashmir"
    assert find_state("Texas") is None


# --- Reading a file --------------------------------------------------------------


def test_a_file_as_excel_saves_it() -> None:
    file = read_price_file(
        "﻿Item Code;Quoted Amount;City;Date;Inverter;AC Type;Tonnage;Notes\r\n"
        'GAS REFILL R32;"₹ 2,500.50";pune;13-12-2024;Yes;Split;1.5 ton;from a friend\r\n'
        ";;;;;;;\r\n"
        "pcb_repair;900/-;Wakad;2 Jan 2025;;;;\r\n"
    )
    assert (file.problems, file.unused_columns) == ([], ["Notes"])
    first, second = file.prices
    assert (first.item, first.quoted_amount_paise) == ("gas_refill_R32", 250050)
    assert (first.city, first.state, first.tonnage) == ("Pune", "Maharashtra", 1.5)
    assert (first.is_inverter, first.ac_type) == (True, "SPLIT")
    assert first.quoted_on.isoformat() == "2024-12-13"
    assert (second.item, second.quoted_amount_paise, second.state) == ("PCB_repair", 90000, None)


def test_every_mistake_is_named() -> None:
    tomorrow = today_in_india() + timedelta(days=1)
    file = read_price_file(
        f"{HEADING}\n"
        "gas,2500,Pune,2024-12-13,,,\n"
        f"other,two,Pune,{tomorrow},,,\n"
        "\n"
        "capacitor,0,,13/13/2024,Texas,9,12.345\n"
    )
    assert [(p.row, p.column) for p in file.problems] == [
        (2, "item_code"),
        (3, "item_code"), (3, "quoted_amount"),
        (5, "final_amount"), (5, "city"), (5, "date"),
    ]  # fmt: skip
    file = read_price_file(f"{HEADING}\ncapacitor,0,Pune,{tomorrow},Texas,9,\n")
    assert {p.column for p in file.problems} == {"quoted_amount", "date", "state", "tonnage"}


@pytest.mark.parametrize(
    ("text", "message"),
    [
        ("PK\x03\x04", "not a CSV"),
        ("item_code,city\ncapacitor,Pune", "quoted_amount, date"),
        (f"{HEADING},City\n", "twice: city"),
        (HEADING, "no prices"),
        (HEADING + "\ncapacitor,1,Pune,2024-12-13" * 2001, "more than 2000"),
    ],
)
def test_files_that_cannot_be_read(text: str, message: str) -> None:
    file = read_price_file(text)
    assert file.prices == []
    assert message in file.problems[0].message


# --- The book ----------------------------------------------------------------------


def test_only_admins(client: TestClient) -> None:
    for who in (OWNER, REVIEWER):
        assert client.get("/price-book", headers=who).status_code == 403
        assert client.get("/price-book/prices", headers=who).status_code == 403
        body = {"csv": "x", "check_only": True}
        assert client.post("/price-book/import", json=body, headers=who).status_code == 403
        assert client.post("/price-book/prices", json={}, headers=who).status_code == 403
    assert client.get("/price-book").status_code == 401


def test_import_is_checked_first_and_adds_once(client: TestClient) -> None:
    rows = ["capacitor,100,Pune,2024-12-13,,,", "capacitor,100,Pune,2024-12-13,,,"]
    report = ok(load(client, *rows, check_only=True))
    assert (report["new"], report["already_there"], report["problems"]) == (2, 0, [])
    assert book(client)["ranges"] == []

    # Two equal rows are two quotes, but the same file again is not.
    assert ok(load(client, *rows))["new"] == 2
    report = ok(load(client, *rows, "capacitor,120,Poona,2024-12-14,,,"))
    assert (report["new"], report["already_there"]) == (1, 2)
    assert book(client)["cities"] == [{"city": "Pune", "count": 3}]

    bad = load(client, "capacitor,130,Pune,2024-12-13,,,", "fuse,1,Pune,2024-12-13,,,")
    assert error(bad) == (422, "PRICE_FILE_HAS_PROBLEMS")
    assert book(client)["cities"] == [{"city": "Pune", "count": 3}]


def test_ranges_fall_back_to_the_state_and_the_country(client: TestClient) -> None:
    pune = [f"capacitor,{rupees},Pune,2024-12-13,,," for rupees in (100, 200, 300, 400, 500)]
    ok(load(client, *pune, "capacitor,900,Nagpur,2025-01-01,,,", "compressor,50,Delhi,2025-01-01,,,"))
    here = book(client, "pune")["ranges"]
    assert short(here[0]) == ("capacitor", "CITY", "Pune", 5, 20000, 30000, 40000)
    assert (here[0]["is_low_data"], here[0]["latest_on"]) == (False, "2024-12-13")
    # One price is all there is, wherever it comes from.
    assert short(here[1]) == ("compressor", "COUNTRY", "India", 1, 5000, 5000, 5000)
    assert here[1]["is_low_data"] is True

    assert short(book(client, "Nagpur")["ranges"][0]) == (
        "capacitor", "STATE", "Maharashtra", 6, 22500, 35000, 47500,
    )
    assert book(client, "Chennai")["ranges"][0]["place"] == "India"
    assert book(client)["ranges"][0]["level"] == "COUNTRY"


def test_an_unlisted_city_learns_its_state_from_a_price(client: TestClient) -> None:
    many = [f"capacitor,{rupees},Pune,2024-12-13,,," for rupees in (100, 200, 300, 400)]
    ok(load(client, *many, "capacitor,500,Baramati,2024-12-13,maharashtra,,"))
    assert book(client, "Baramati")["ranges"][0]["level"] == "STATE"


def test_what_was_paid_counts_more_than_what_was_asked(client: TestClient) -> None:
    ok(load(client, "capacitor,900,Pune,2024-12-13,,,400"))
    assert book(client)["ranges"][0]["median_paise"] == 40000


def test_one_price_by_hand(client: TestClient) -> None:
    price = {
        "item": "fan_motor", "quoted_amount_paise": 120000, "city": "Gurgaon",
        "quoted_on": "2025-01-01",
    }
    add = lambda body: client.post("/price-book/prices", json=body, headers=ADMIN)  # noqa: E731
    added = ok(add(price), 201)
    assert (added["city"], added["state"], added["source"]) == ("Gurugram", "Haryana", "MANUAL")
    assert error(add(price)) == (409, "PRICE_EXISTS")
    ok(add(price | {"area": "Sector 5"}), 201)
    for wrong in ({"item": "other"}, {"quoted_on": "2999-01-01"}, {"state": "Texas"}):
        assert add(price | wrong).status_code == 422

    url = f"/price-book/prices/{added['id']}"
    ok(client.patch(url, json={"status": "LEFT_OUT"}, headers=ADMIN))
    assert book(client)["ranges"][0]["count"] == 1
    left_out = ok(client.get("/price-book/prices?status=LEFT_OUT", headers=ADMIN))
    assert [item["id"] for item in left_out["items"]] == [added["id"]]
    ok(client.patch(url, json={"status": "IN_USE"}, headers=ADMIN))
    assert book(client)["ranges"][0]["count"] == 2
    assert client.patch(url, json={"status": "WAITING"}, headers=ADMIN).status_code == 422


# --- In a review -------------------------------------------------------------------


MOTOR = [{"item": "fan_motor", "amount_paise": 50100}]
OVER = {
    "verdict": "OVERPRICED", "fair_min_paise": 20000, "fair_max_paise": 40000, "reason": "High.",
}  # fmt: skip


def test_the_book_suggests_and_the_reviewer_decides(
    client: TestClient, send: Callable[..., Json]  # noqa: F811
) -> None:
    ok(load(client, *[f"fan_motor,{n},Pune,2024-12-13,,," for n in (100, 200, 300, 400, 500)]))
    # The fair range ends at 400, and a quarter above that is 500.
    for paise, verdict, source in (
        (50100, OVER, "BOTH"), (50000, OVER, "REVIEWER"), (50000, {"verdict": "FAIR"}, "BOTH"),
    ):  # fmt: skip
        quote = send(lines=[{"item": "fan_motor", "amount_paise": paise}])
        review = ok(claim(client, quote))
        assert [short(found)[4:] for found in review["price_ranges"]] == [(20000, 30000, 40000)]
        assert ok(judge(client, quote, verdict))["verdict"]["source"] == source


def test_gas_rules_come_before_the_price(
    client: TestClient, send: Callable[..., Json]  # noqa: F811
) -> None:
    ok(load(client, "gas_refill_R32,100,Pune,2024-12-13,,,"))
    quote = send(lines=[{"item": "gas_refill_R32", "amount_paise": 50100}])
    ok(claim(client, quote))
    assert ok(judge(client, quote, LEAK))["verdict"]["source"] == "BOTH"
    rows = run_sql(
        client, "SELECT suggested FROM quote_lines WHERE quote_check_id = :id", id=quote["id"]
    )
    assert rows[0][0] == "LEAK_TEST_FIRST"


def test_approved_prices_wait_for_an_admin(
    client: TestClient, send: Callable[..., Json]  # noqa: F811
) -> None:
    other = {"item": "other", "description": "Pipe", "amount_paise": 100}
    for decision in ("REJECT", "REVISE", "APPROVE"):
        quote = send(lines=[*MOTOR, other])
        ok(claim(client, quote))
        ok(judge(client, quote, {"verdict": "FAIR"}, {"verdict": "FAIR"}))
        ok(decide(client, quote, decision))
    found = book(client)
    assert (found["waiting"], found["ranges"]) == (1, [])
    waiting = client.get("/price-book/prices?status=WAITING", headers=ADMIN)
    [price] = ok(waiting)["items"]
    assert (price["item"], price["quoted_amount_paise"]) == ("fan_motor", 50100)
    assert (price["source"], price["quote_check_id"]) == ("CHECK", quote["id"])
    assert price["verdict"] == "FAIR"
    assert (price["city"], price["brand"], price["tonnage"]) == ("Pune", "Voltas", 1.5)
    assert "Secret Lane" not in waiting.text
    body = {"status": "IN_USE"}
    ok(client.patch(f"/price-book/prices/{price['id']}", json=body, headers=ADMIN))
    found = book(client, "Pune")
    assert (found["waiting"], found["ranges"][0]["count"]) == (0, 1)
