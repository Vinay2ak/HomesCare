"""Bengaluru demo data: `make seed`, or `docker compose run --rm --build demo-seed`.

Accounts are written to core-api's database, because the API cannot create
staff or verified, rated workers. Everything else goes through the APIs, so
escrow ledgers, warranties, verdicts and messages are the ones the system really makes.

Only for the database of docker compose: everyone can read the demo staff's
authenticator secret below.

Safe to run again: existing records are found and reused, and a job that an
earlier run left half done is continued. Once the job that is waiting for
approval has been approved or disputed, the next run adds a new one.
"""

import asyncio
import os
import secrets
import sys
import time
from collections.abc import Awaitable, Callable
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit
from uuid import UUID

import httpx
from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert

from app.config import get_settings
from app.models import STAFF_ROLES, User, WorkerProfile
from app.services.consents import NOTICE_VERSION
from homecare_shared.auth import CurrentUser, create_access_token
from homecare_shared.crypto import phone_hash
from homecare_shared.db import create_engine
from homecare_shared.dev_tokens import require_development

Json = dict[str, Any]
MEDIA = Path(__file__).parent / "demo_media"

# The login page has the same one, for its demo buttons.
DEMO_TOTP_SECRET = "HOMECAREDEMOONLYHOMECAREDEMOONLY"
# Numbers that can never belong to a real subscriber.
USERS: dict[str, Json] = {
    "nri": {"id": UUID(int=101), "phone": "+12025550143", "role": "homeowner",
            "full_name": "Arjun Rao"},
    "family": {"id": UUID(int=102), "phone": "+910000000102", "role": "homeowner",
               "full_name": "Lakshmi Iyer"},
    "admin": {"id": UUID(int=103), "phone": "+910000000103", "role": "admin",
              "full_name": "HomeCare Support"},
    "ac_worker": {"id": UUID(int=104), "phone": "+910000000104", "role": "technician",
                  "full_name": "Manjunath Gowda"},
    "electrician": {"id": UUID(int=105), "phone": "+910000000105", "role": "technician",
                    "full_name": "Imran Pasha"},
    "reviewer": {"id": UUID(int=106), "phone": "+910000000106", "role": "reviewer",
                 "full_name": "Meera Nair"},
}
WORKERS: dict[str, Json] = {
    "ac_worker": {"skills": ["AC", "GEYSER"], "rating_average": 4.8, "rating_count": 126},
    "electrician": {"skills": ["ELECTRICAL_DB", "PLUMBING", "RO"], "rating_average": 4.6,
                    "rating_count": 89},
}
HOMES: list[Json] = [
    {
        "owner": "nri",
        "home": {"nickname": "Whitefield Flat", "address_line": "ITPL Main Road, Whitefield",
                 "city": "Bengaluru", "society_name": "Lakeview Residency",
                 "flat_number": "C-1204"},
        "rooms": [("Master Bedroom", "12"), ("Bathroom", "12"), ("Utility", "12"),
                  ("Living Room", "12")],
        "assets": [
            {"room": "Master Bedroom", "category": "AC", "brand": "Daikin",
             "model_number": "FTKL50UV (1.5 ton split)", "serial_number": "DEMO-DKN-0001",
             "purchase_date": "2023-04-12", "warranty_expiry": "2028-04-11",
             "health_status": "NEEDS_REPAIR"},
            {"room": "Bathroom", "category": "GEYSER", "brand": "AO Smith",
             "model_number": "HSE-VAS 15 L", "serial_number": "DEMO-AOS-0001",
             "purchase_date": "2022-11-05", "warranty_expiry": "2027-11-04",
             "health_status": "SERVICE_DUE"},
            {"room": "Utility", "category": "ELECTRICAL_DB", "brand": "Havells",
             "model_number": "12-way SPN main board", "serial_number": "DEMO-HVL-0001",
             "purchase_date": "2021-08-20", "health_status": "NEEDS_REPAIR"},
            {"room": "Living Room", "category": "AC", "brand": "Voltas",
             "model_number": "185V Vectra", "serial_number": "DEMO-VLT-0001",
             "purchase_date": "2021-05-02", "health_status": "HEALTHY"},
        ],
    },
    {
        "owner": "family",
        "home": {"nickname": "Indiranagar Home", "address_line": "12th Main Road, Indiranagar",
                 "city": "Bengaluru", "society_name": None, "flat_number": "Ground floor"},
        "rooms": [("Kitchen", "0"), ("Family Bathroom", "0")],
        "assets": [
            {"room": "Kitchen", "category": "RO", "brand": "Kent",
             "model_number": "Grand Plus 9 L", "serial_number": "DEMO-KNT-0001",
             "purchase_date": "2024-01-18", "health_status": "HEALTHY"},
            {"room": "Family Bathroom", "category": "PLUMBING", "brand": "Jaquar",
             "model_number": "Bathroom plumbing zone", "serial_number": "DEMO-PLB-0001",
             "purchase_date": "2020-06-10", "health_status": "NEEDS_REPAIR"},
        ],
    },
]
JOBS: list[Json] = [
    {
        "serial": "DEMO-DKN-0001", "worker": "ac_worker", "media": "ac", "amount": 2850,
        "finish": True, "title": "Bedroom AC not cooling",
        "description": "The AC runs all night but the room stays at 29 degrees.",
        "estimate": (1500, 3500),
        "notes": "Cleaned the choked coil, replaced the 45 MFD capacitor and checked gas pressure.",
    },
    {
        "serial": "DEMO-PLB-0001", "worker": "electrician", "media": "plumbing", "amount": 1250,
        "finish": True, "title": "Leak under the bathroom basin",
        "description": "Water collects below the basin within an hour of mopping.",
        "estimate": (500, 2000),
        "notes": "Replaced the cracked waste pipe and the angle valve. Ran water for 10 minutes.",
    },
    {
        "serial": "DEMO-HVL-0001", "worker": "electrician", "media": "electrical", "amount": 1800,
        "finish": False, "title": "Main board trips when the geyser is on",
        "description": "The main MCB trips two or three times a week and smells slightly burnt.",
        "estimate": (800, 2500),
        "notes": "Replaced the burnt 32 A MCB, tightened the neutral bar and tested under load.",
        "parts": ["electrical_part_old.jpg", "electrical_part_new.jpg"],
        "bill": "electrical_bill.jpg",
    },
]
# One repair, from a gas refill that costs too much to the price that was paid. All prices
# are made up: the reasons say so, and they are kept out of the price book.
QUOTE_AC: Json = {"ac_type": "SPLIT", "tonnage": 1.5, "is_inverter": True, "purchase_year": 2021}
QUOTE_MODEL = "185V Vectra"
TECHNICIAN_UPI = "demo.technician@okaxis"
QUOTES: list[Json] = [
    {
        "photo": "quote_first.jpg", "gauge": "gauge.jpg",
        "items": {"visit_fee": 300, "leak_fix_brazing": 1500, "gas_refill_R32": 5500},
        "overpriced": {"gas_refill_R32": (2500, 3500)},
        "reason": "Demo: the leak repair is fine, but the gas refill costs far more than usual.",
        "ask": "Can you bring the gas refill into the fair range?",
        "decision": "REVISE",
    },
    {
        "photo": "quote_second.jpg", "gauge": None,
        "items": {"visit_fee": 300, "leak_fix_brazing": 1500, "gas_refill_R32": 3200},
        "overpriced": {},
        "reason": "Demo: the prices are in line with what these jobs usually cost.",
        "ask": None,
        "decision": "APPROVE",
    },
]


class Api:
    """Calls one service as one user, and stops on any error."""

    def __init__(self, client: httpx.AsyncClient, user: Json | None) -> None:
        self._client = client
        self._headers: dict[str, str] = {}
        if user:
            token = create_access_token(
                CurrentUser(user_id=user["id"], role=user["role"], phone=user["phone"])
            )
            self._headers["Authorization"] = f"Bearer {token}"

    async def __call__(
        self, method: str, path: str, body: Json | None = None, key: str | None = None
    ) -> Any:
        headers = self._headers | ({"Idempotency-Key": key} if key else {})
        response = await self._client.request(method, path, json=body, headers=headers)
        if response.is_error:
            sys.exit(f"{method} {path} failed with {response.status_code}: {response.text}")
        return response.json() if response.content else None


async def seed_accounts() -> None:
    settings = get_settings()
    engine = create_engine(settings.database_url.get_secret_value(), settings.db_schema)
    try:
        async with engine.begin() as connection:
            for name, user in USERS.items():
                staff = {"totp_secret": DEMO_TOTP_SECRET} if user["role"] in STAFF_ROLES else {}
                await connection.execute(
                    insert(User).values(**user, **staff).on_conflict_do_nothing()
                )
                # Someone may already have signed up with this number through the app.
                row = (
                    await connection.execute(
                        select(User.id, User.role).where(User.phone_hash == phone_hash(user["phone"]))
                    )
                ).one()
                if row.role != user["role"]:
                    sys.exit(f"{user['phone']} already exists with the role {row.role}")
                user["id"] = row.id
                if staff:
                    # Also for a demo account from before there was a second step.
                    await connection.execute(
                        update(User).where(User.id == row.id, User.totp_secret.is_(None))
                        .values(**staff)
                    )
                if name in WORKERS:
                    profile = WORKERS[name] | {"is_verified": True}
                    await connection.execute(
                        insert(WorkerProfile)
                        .values(user_id=row.id, **profile)
                        .on_conflict_do_update(index_elements=[WorkerProfile.user_id], set_=profile)
                    )
    finally:
        await engine.dispose()


async def seed_home(core: Api, spec: Json) -> dict[str, Json]:
    """Return the home's assets by serial number."""
    homes = await core("GET", "/homes")
    home = next((h for h in homes if h["nickname"] == spec["home"]["nickname"]), None)
    home = home or await core("POST", "/homes", spec["home"])
    detail = await core("GET", f"/homes/{home['id']}")

    rooms = {room["name"]: room["id"] for room in detail["rooms"]}
    for name, floor in spec["rooms"]:
        if name not in rooms:
            room = await core("POST", f"/homes/{home['id']}/rooms", {"name": name, "floor": floor})
            rooms[name] = room["id"]

    existing = {(a["category"], a["model_number"]): a["id"] for a in detail["assets"]}
    assets: dict[str, Json] = {}
    for asset in spec["assets"]:
        body = {k: v for k, v in asset.items() if k != "room"} | {"room_id": rooms[asset["room"]]}
        asset_id = existing.get((asset["category"], asset["model_number"]))
        if asset_id is None:
            asset_id = (await core("POST", f"/homes/{home['id']}/assets", body))["id"]
        assets[asset["serial_number"]] = {"id": asset_id, "category": asset["category"],
                                          "home_id": home["id"]}
    return assets


async def put_file(upload_url: str, data: bytes, headers: dict[str, str] | None = None) -> None:
    # Connect to storage inside Docker, but keep the Host the signature covers.
    url = urlsplit(upload_url)
    async with httpx.AsyncClient(timeout=30) as client:
        response = await client.put(
            f"{os.environ['S3_ENDPOINT_URL']}{url.path}?{url.query}",
            content=data,
            headers={"Host": url.netloc} | (headers or {}),
        )
    if response.is_error:
        sys.exit(f"An upload failed with {response.status_code}: {response.text}")


async def upload(media: Api, token: str, purpose: str, path: Path) -> str:
    data = path.read_bytes()
    ticket = await media(
        "POST", f"/media/worker-link/{token}/presign-upload",
        {"purpose": purpose, "content_type": "image/jpeg", "size_bytes": len(data)},
    )
    await put_file(ticket["upload_url"], data, {"Content-Type": "image/jpeg"})
    return ticket["object_key"]


async def wait_for(what: str, look: Callable[[], Awaitable[bool]]) -> None:
    deadline = time.monotonic() + 60
    while not await look():
        if time.monotonic() > deadline:
            sys.exit(f"{what}. Are all the workers running?")
        await asyncio.sleep(0.5)


async def seed_job(owner: Api, escrow: Api, public: Api, media: Api, spec: Json, asset: Json) -> Json:
    page = await owner("GET", f"/jobs?home_id={asset['home_id']}&limit=100")
    job = next(
        (
            j for j in page["items"]
            if j["title"] == spec["title"]
            and (spec["finish"] or j["status"] in ("OPEN", "ASSIGNED", "PROOF_SUBMITTED"))
        ),
        None,
    )
    if job is None:
        low, high = spec["estimate"]
        job = await owner("POST", "/jobs", {
            "home_id": asset["home_id"], "asset_id": asset["id"], "category": asset["category"],
            "job_source": "PLATFORM_BOOKED", "title": spec["title"],
            "description": spec["description"], "estimated_min_inr": low,
            "estimated_max_inr": high,
        })
    url = f"/jobs/{job['id']}"
    if job["status"] == "OPEN":
        worker_id = str(USERS[spec["worker"]]["id"])
        job = await owner("PATCH", f"{url}/assign", {"worker_id": worker_id})
    if job["status"] == "ASSIGNED":
        # Repeating these with the same keys returns the first result.
        account = await escrow(
            "POST", "/escrow",
            {"job_id": job["id"], "gross_amount_paise": spec["amount"] * 100},
            key=f"demo-create-{job['id']}",
        )
        await escrow("POST", f"/escrow/{account['id']}/fund", key=f"demo-fund-{job['id']}")
        token = job["worker_magic_token"]
        before = await upload(media, token, "BEFORE_PROOF", MEDIA / f"{spec['media']}_before.jpg")
        after = await upload(media, token, "AFTER_PROOF", MEDIA / f"{spec['media']}_after.jpg")
        parts = [await upload(media, token, "PART_PROOF", MEDIA / n) for n in spec.get("parts", [])]
        bill = await upload(media, token, "INVOICE", MEDIA / spec["bill"]) if "bill" in spec else None
        await public("POST", f"/worker-link/{token}/submit-proof", {
            "part_photo_keys": parts, "invoice_photo_key": bill,
            "before_photo_keys": [before], "after_photo_keys": [after],
            "final_amount_inr": spec["amount"], "notes": spec["notes"],
        })
        job = await owner("GET", url)
    if spec["finish"] and job["status"] in ("PROOF_SUBMITTED", "APPROVED"):
        await owner("POST", f"{url}/approve")

        async def is_completed() -> bool:
            return (await owner("GET", url))["status"] == "COMPLETED"

        await wait_for("The job was not completed", is_completed)
    return await owner("GET", url)


async def send_quote(quote: Json, public: Api, media: Api, spec: Json) -> None:
    """What the parent and the technician do on the link."""
    key = secrets.token_urlsafe(32)
    consent = {"notice_version": NOTICE_VERSION, "language": "en"}
    await public("POST", f"/quote-link/{quote['link_token']}/start",
                 {"device_key": key, "consent": consent})
    guest = f"/media/quote-upload/{key}"
    photos = {"QUOTE_PHOTO": spec["photo"], "GAUGE_PHOTO": spec["gauge"]}
    for purpose, name in photos.items():
        if name is None:
            continue
        data = (MEDIA / name).read_bytes()
        code = (await media("POST", f"{guest}/capture-code"))["code"]
        ticket = await media("POST", f"{guest}/files", {
            "purpose": purpose, "content_type": "image/jpeg", "size_bytes": len(data),
            "capture_code": code,
        })
        for part in ticket["missing_parts"]:
            start = (part["number"] - 1) * ticket["part_bytes"]
            await put_file(part["upload_url"], data[start : start + ticket["part_bytes"]])
        await media("POST", f"{guest}/files/{ticket['id']}/complete")

    async def are_ready() -> bool:
        files = await media("GET", f"{guest}/files")
        return all(file["status"] == "READY" for file in files)

    await wait_for("The photos of the quote were not checked", are_ready)
    await public("POST", f"/quote-upload/{key}/send", {
        "lines": [{"item": item, "amount_paise": rupees * 100}
                  for item, rupees in spec["items"].items()],
        "upi_id": TECHNICIAN_UPI,
    })


async def judge_quote(reviewer: Api, quote_id: str, spec: Json) -> None:
    review = await reviewer("POST", f"/reviews/{quote_id}/claim", {"take_over": True})
    lines = []
    for line in review["lines"]:
        judged: Json = {"line_id": line["id"], "verdict": "FAIR"}
        if fair := spec["overpriced"].get(line["item"]):
            judged |= {"verdict": "OVERPRICED", "reason": "Demo: the usual price here is lower.",
                       "fair_min_paise": fair[0] * 100, "fair_max_paise": fair[1] * 100}
        lines.append(judged)
    await reviewer("POST", f"/reviews/{quote_id}/verdict",
                   {"lines": lines, "reason": spec["reason"], "ask": spec["ask"]})


async def seed_quote(
    owner: Api, reviewer: Api, admin: Api, public: Api, media: Api, asset: Json
) -> Json:
    """Takes the check one step at a time, from wherever an earlier run stopped."""
    created = await owner("GET", f"/quote-checks?home_id={asset['home_id']}&limit=100")
    quote_id = next((q["id"] for q in created["items"] if q["asset"]["model_number"] == QUOTE_MODEL), None)
    if quote_id is None:
        body = QUOTE_AC | {"home_id": asset["home_id"], "asset_id": asset["id"]}
        quote_id = (await owner("POST", "/quote-checks", body))["id"]

    while (quote := await owner("GET", f"/quote-checks/{quote_id}"))["status"] != "CLOSED":
        url, status = f"/quote-checks/{quote_id}", quote["status"]
        spec = QUOTES[1 if quote["revision_of_id"] else 0]
        if status == "LINK_SENT":
            if quote["opened_at"]:
                quote = await owner("POST", f"{url}/link")
            await send_quote(quote, public, media, spec)
        elif status in ("UPLOADED", "IN_REVIEW"):
            await judge_quote(reviewer, quote_id, spec)
        elif status == "VERDICT_READY":
            decided = await owner("POST", f"{url}/decision", {"decision": spec["decision"]})
            quote_id = decided["next_version_id"] or quote_id
        elif status == "APPROVED":
            if not (await owner("GET", "/payments/prices"))["is_open"]:
                break  # PAYMENTS_SIMULATED is off, so the fee stays open.
            payment = await owner("POST", f"{url}/fee", {"kind": "CHECK"})
            await owner("POST", f"/payments/{payment['id']}/simulate")
        elif status == "PAID":
            paid = sum(spec["items"].values()) * 100
            await owner("POST", f"{url}/outcome", {"final_amount_paise": paid, "is_fixed": True})
        else:
            break  # Someone took it another way by hand.

    # Made-up prices must never tell a real family what is fair.
    waiting = await admin("GET", "/price-book/prices?status=WAITING&limit=100")
    for price in waiting["items"]:
        if price["quote_check_id"] == quote_id:
            await admin("PATCH", f"/price-book/prices/{price['id']}", {"status": "LEFT_OUT"})
    return quote


async def main() -> None:
    require_development()
    database = urlsplit(get_settings().database_url.get_secret_value())
    if database.hostname != "postgres":
        sys.exit("Demo accounts are only for the database of docker compose")
    await seed_accounts()
    async with (
        httpx.AsyncClient(base_url=os.environ["CORE_URL"], timeout=30) as core,
        httpx.AsyncClient(base_url=os.environ["ESCROW_SERVICE_URL"], timeout=30) as escrow,
        httpx.AsyncClient(base_url=os.environ["AI_URL"], timeout=30) as ai,
    ):
        for user in USERS.values():
            if user["role"] == "homeowner":
                for kind in ("NOTICE", "HOME_MEDIA"):
                    agreed = {"kind": kind, "notice_version": NOTICE_VERSION, "language": "en"}
                    await Api(core, user)("POST", "/me/consents", agreed)

        owners: dict[str, str] = {}
        assets: dict[str, Json] = {}
        for spec in HOMES:
            found = await seed_home(Api(core, USERS[spec["owner"]]), spec)
            assets |= found
            owners |= dict.fromkeys(found, spec["owner"])

        print("\nJobs")
        for spec in JOBS:
            user = USERS[owners[spec["serial"]]]
            job = await seed_job(
                Api(core, user), Api(escrow, user), Api(core, None), Api(ai, None),
                spec, assets[spec["serial"]],
            )
            code = job["warranty"]["certificate_code"] if job["warranty"] else "no warranty yet"
            print(f"  {job['status']:<16} {spec['title']}  ({code})\n{'':19}{job['id']}")

        quote = await seed_quote(
            Api(core, USERS["nri"]), Api(core, USERS["reviewer"]), Api(core, USERS["admin"]),
            Api(core, None), Api(ai, None), assets["DEMO-VLT-0001"],
        )
        print(f"\nQuote check\n  {quote['status']:<16} Voltas AC, a gas refill that cost too much"
              f"\n{'':19}{quote['id']}")

        print("\nPublic passports")
        for spec in HOMES:
            for home in await Api(core, USERS[spec["owner"]])("GET", "/homes"):
                if home["nickname"] == spec["home"]["nickname"]:
                    slug = home["public_passport_slug"]
                    print(f"  {home['nickname']:<18} /api/core/passport/{slug}")

    print("\nAccounts: request a code with POST /api/core/auth/request-otp")
    for user in USERS.values():
        print(f"  {user['phone']:<15} {user['role']:<11} {user['full_name']}")
    print("\nThe PROOF_SUBMITTED job belongs to Arjun Rao and is ready to approve.")


if __name__ == "__main__":
    asyncio.run(main())
