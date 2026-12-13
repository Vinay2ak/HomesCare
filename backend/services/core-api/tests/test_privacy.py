from uuid import uuid4

import httpx
import pytest
from fastapi.testclient import TestClient

from app.services.consents import NOTICE_VERSION
from app.services.guest_links import is_genuine
from homecare_shared.crypto import phone_hash
from tests.test_auth import bearer, request_code, verify
from tests.test_domain import Json, error, ok
from tests.test_outcomes import outcome
from tests.test_quotes import CONSENT, DETAILS, INTERNAL, add_file, run_sql
from tests.test_reviews import FAIR, REVIEWER, claim, judge

ADDRESS = "7 Hidden Road"


class Family:
    """A new account with a home and an AC."""

    def __init__(self, client: TestClient) -> None:
        self.client = client
        self.phone = f"+91{uuid4().int % 10**10:010d}"
        login = ok(verify(client, request_code(client, self.phone), self.phone, full_name="Kamla"))
        self.id, self.headers = login["user"]["id"], bearer(login)
        self.agree("NOTICE")
        body = {"nickname": "Ma", "address_line": ADDRESS, "city": "Pune", "flat_number": "9"}
        self.home = ok(self.post("/homes", body), 201)
        asset = {"category": "AC", "brand": "LG", "serial_number": "SN-77"}
        self.asset = ok(self.post(f"/homes/{self.home['id']}/assets", asset), 201)

    def post(self, url: str, body: Json | None = None) -> httpx.Response:
        return self.client.post(url, json=body, headers=self.headers)

    def agree(self, kind: str, version: str = NOTICE_VERSION) -> httpx.Response:
        body = {"kind": kind, "notice_version": version, "language": "hi"}
        return self.post("/me/consents", body)

    def create_quote(self) -> httpx.Response:
        return self.post(
            "/quote-checks",
            {"home_id": self.home["id"], "asset_id": self.asset["id"]} | DETAILS,
        )

    def quote(self) -> Json:
        return ok(self.create_quote(), 201)

    def read(self, quote: Json) -> httpx.Response:
        return self.client.get(f"/quote-checks/{quote['id']}", headers=self.headers)

    def closed_quote(self) -> Json:
        """From the link to the end, with a photo, a fee and a price in the book."""
        quote, key = self.quote(), uuid4().hex + "k" * 11
        start = {"device_key": key, "consent": CONSENT}
        ok(self.client.post(f"/quote-link/{quote['link_token']}/start", json=start))
        add_file(self.client, quote)
        line = {"item": "capacitor", "amount_paise": 90000}
        send = {"lines": [line], "upi_id": "ravi@okaxis"}
        ok(self.client.post(f"/quote-upload/{key}/send", json=send))
        ok(claim(self.client, quote))
        ok(judge(self.client, ok(self.read(quote)), FAIR))
        ok(self.post(f"/quote-checks/{quote['id']}/decision", {"decision": "APPROVE"}))
        payment = ok(self.post(f"/quote-checks/{quote['id']}/fee", {"kind": "CHECK"}))
        ok(self.post(f"/payments/{payment['id']}/simulate"))
        ok(outcome(self.client, quote, 80000, who=self.headers))
        return quote

    def delete(self) -> httpx.Response:
        return self.client.delete("/me", headers=self.headers)


@pytest.fixture
def family(client: TestClient) -> Family:
    return Family(client)


def collect(client: TestClient) -> list[Json]:
    return ok(client.post("/internal/erasures/collect", headers=INTERNAL))


def erasure_for(client: TestClient, quote: Json) -> list[Json]:
    return [task for task in collect(client) if quote["id"] in task["quote_check_ids"]]


# --- Encryption -------------------------------------------------------------------


def test_nothing_personal_is_readable_in_the_database(client: TestClient, family: Family) -> None:
    [user] = run_sql(client, "SELECT * FROM users WHERE id = :id", id=family.id)
    [home] = run_sql(client, "SELECT * FROM homes WHERE id = :id", id=family.home["id"])
    stored = str((user, home))
    for secret in (family.phone, "Kamla", ADDRESS, "'Ma'"):
        assert secret not in stored
    assert user.phone_hash == phone_hash(family.phone)
    assert family.home["address_line"] == ADDRESS


# --- Consent ----------------------------------------------------------------------


def test_photos_from_the_home_need_their_own_yes(client: TestClient, family: Family) -> None:
    assert error(family.create_quote()) == (403, "HOME_MEDIA_NOT_ALLOWED")
    assert error(family.agree("HOME_MEDIA", "2020-01-01")) == (409, "NOTICE_CHANGED")
    assert ok(family.agree("HOME_MEDIA"))["allows_home_media"]
    ok(family.agree("HOME_MEDIA"))  # Safe to repeat.
    family.quote()
    rows = run_sql(client, "SELECT kind, language FROM consents WHERE user_id = :id", id=family.id)
    assert sorted(map(tuple, rows)) == [("HOME_MEDIA", "hi"), ("NOTICE", "hi")]


def test_the_person_in_the_home_agrees_on_the_link(client: TestClient, family: Family) -> None:
    family.agree("HOME_MEDIA")
    quote = family.quote()
    url, key = f"/quote-link/{quote['link_token']}/start", "g" * 32 + uuid4().hex[:11]
    assert client.post(url, json={"device_key": key}).status_code == 422
    old = {"notice_version": "2020-01-01", "language": "en"}
    refused = client.post(url, json={"device_key": key, "consent": old})
    assert error(refused) == (409, "NOTICE_CHANGED")
    for _ in range(2):
        ok(client.post(url, json={"device_key": key, "consent": CONSENT}))
    sql = "SELECT kind, language FROM consents WHERE quote_check_id = :id"
    assert [tuple(row) for row in run_sql(client, sql, id=quote["id"])] == [("HOME_MEDIA", "hi")]


def test_taking_the_yes_back_deletes_the_files(client: TestClient, family: Family) -> None:
    family.agree("HOME_MEDIA")
    quote = family.closed_quote()
    waiting = family.quote()
    assert len(ok(family.read(quote))["files"]) == 1
    user = ok(client.delete("/me/consents/home-media", headers=family.headers))
    assert user["has_accepted_notice"] and not user["allows_home_media"]
    assert ok(family.read(quote))["files"] == []
    assert error(client.get(f"/quote-link/{waiting['link_token']}")) == (410, "LINK_EXPIRED")
    renewed = family.post(f"/quote-checks/{waiting['id']}/link")
    assert error(renewed) == (403, "HOME_MEDIA_NOT_ALLOWED")

    [task] = erasure_for(client, quote)
    assert task["user_id"] is None and waiting["id"] in task["quote_check_ids"]
    done = client.post(f"/internal/erasures/{task['id']}/done", headers=INTERNAL)
    assert done.status_code == 204
    assert erasure_for(client, quote) == []


def test_files_go_180_days_after_the_end(client: TestClient, family: Family) -> None:
    family.agree("HOME_MEDIA")
    quote = family.closed_quote()

    def age(days: int) -> None:
        run_sql(
            client,
            "UPDATE quote_events SET occurred_at = now() - make_interval(days => :days) "
            "WHERE quote_check_id = :id",
            days=days, id=quote["id"],
        )

    age(179)
    assert erasure_for(client, quote) == []
    assert len(ok(family.read(quote))["files"]) == 1
    age(181)
    [task] = erasure_for(client, quote)
    assert task["user_id"] is None
    assert ok(family.read(quote))["files"] == []
    assert len(erasure_for(client, quote)) == 1  # Until it is done, and only once.


# --- Export and deletion ----------------------------------------------------------


def test_export(client: TestClient, family: Family) -> None:
    family.agree("HOME_MEDIA")
    quote = family.closed_quote()
    response = client.get("/me/export", headers=family.headers)
    data = ok(response)
    assert data["account"][0]["phone"] == family.phone
    assert data["homes"][0]["address_line"] == ADDRESS
    assert [item["id"] for item in data["quote_checks"]] == [quote["id"]]
    assert data["quote_outcomes"][0]["final_amount_paise"] == 80000
    assert len(data["consents"]) == 3 and len(data["payments"]) == 1
    for secret in (quote["link_token"], family.asset["qr_code_token"], "totp", "hash"):
        assert secret not in response.text
    assert client.get("/me/export").status_code == 401


def test_delete_everything_about_one_person(client: TestClient, family: Family) -> None:
    family.agree("HOME_MEDIA")
    closed, waiting = family.closed_quote(), family.quote()
    passport = f"/passport/{family.home['public_passport_slug']}"
    ok(client.get(passport))
    assert family.delete().status_code == 204

    for url in ("/auth/me", "/me/export"):
        assert error(client.get(url, headers=family.headers)) == (401, "USER_NOT_FOUND")
    assert error(family.create_quote()) == (401, "USER_NOT_FOUND")
    assert client.get(passport).status_code == 404
    [user] = run_sql(client, "SELECT * FROM users WHERE id = :id", id=family.id)
    assert (user.phone, user.phone_hash, user.full_name) == (None, None, None)

    # Amounts stay for the accounts, without a name on them.
    [kept] = run_sql(client, "SELECT * FROM quote_checks WHERE home_id = :id", id=family.home["id"])
    assert (str(kept.id), kept.technician_upi_id, kept.status) == (closed["id"], None, "CLOSED")
    [task] = erasure_for(client, closed)
    assert task["user_id"] == family.id and waiting["id"] in task["quote_check_ids"]

    # The number is free again, for a new and empty account.
    again = ok(verify(client, request_code(client, family.phone), family.phone))
    assert again["is_new_user"] and ok(client.get("/homes", headers=bearer(again))) == []


def test_not_while_a_repair_is_under_way(client: TestClient, family: Family) -> None:
    job = {
        "home_id": family.home["id"], "asset_id": family.asset["id"], "category": "AC",
        "job_source": "PLATFORM_BOOKED", "title": "Noise", "description": "Loud at night",
        "estimated_min_inr": 1, "estimated_max_inr": 2,
    }
    job_id = ok(family.post("/jobs", job), 201)["id"]
    run_sql(client, "UPDATE jobs SET status = 'ASSIGNED' WHERE id = :id", id=job_id)
    assert error(family.delete()) == (409, "REPAIR_UNDER_WAY")
    run_sql(client, "UPDATE jobs SET status = 'OPEN' WHERE id = :id", id=job_id)
    assert family.delete().status_code == 204
    [left] = run_sql(client, "SELECT * FROM jobs WHERE id = :id", id=job_id)
    assert (left.status, left.title, left.description) == ("CANCELLED", "Repair", "")


def test_staff_cannot_delete_themselves(client: TestClient) -> None:
    assert error(client.delete("/me", headers=REVIEWER)) == (409, "STAFF_ACCOUNT")


# --- Links ------------------------------------------------------------------------


def test_links_are_signed(client: TestClient, family: Family) -> None:
    family.agree("HOME_MEDIA")
    token = family.quote()["link_token"]
    assert is_genuine(token)
    changed = ("B" if token[0] == "A" else "A") + token[1:]
    for wrong in (changed, token[:-4], "", "x" * 54):
        assert not is_genuine(wrong)
    run_sql(client, "UPDATE quote_checks SET link_token = :new WHERE link_token = :old",
            new=changed, old=token)
    assert client.get(f"/quote-link/{changed}").status_code == 404
