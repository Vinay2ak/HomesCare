import asyncio
from typing import Any
from uuid import uuid4

import httpx
import pytest
from arq import Retry
from fastapi.testclient import TestClient

from app.services.whatsapp import SimulatedWhatsAppProvider
from app.workers import arq_worker as worker
from homecare_shared.auth import CurrentUser, create_access_token
from homecare_shared.events import (
    EscrowDisputedEvent,
    EscrowFundedEvent,
    EscrowRefundedEvent,
    EscrowReleasedEvent,
    QuoteCheckEvent,
)

Json = dict[str, Any]


class World:
    """A job as core-api reports it, and an ARQ task context."""

    def __init__(self, client: TestClient) -> None:
        self.client = client
        self.owner = CurrentUser(user_id=uuid4(), role="homeowner", phone="+910000000001")
        self.worker = CurrentUser(user_id=uuid4(), role="technician", phone="+910000000002")
        self.job_id, self.event_id = str(uuid4()), str(uuid4())
        self.warranty: Json = {
            "id": str(uuid4()), "certificate_code": "HC-WR-ABC234", "duration_days": 60,
            "expires_at": "2027-02-01T10:00:00Z",
        }
        self.job: Json = {
            "job_id": self.job_id, "job_title": "AC not cooling", "job_status": "ASSIGNED",
            "home_nickname": "Nest", "worker_magic_token": "tok",
            "homeowner": self.contact(self.owner), "worker": self.contact(self.worker),
            "warranty": None,
        }
        self.expiring: list[Json] = []
        self.quote_id = str(uuid4())
        self.reviewer = CurrentUser(user_id=uuid4(), role="reviewer", phone="+910000000005")
        self.quote: Json = {
            "appliance": "Voltas 1.5 ton split AC", "home_nickname": "Nest", "status": "UPLOADED",
            "result": None, "homeowner": self.contact(self.owner),
            "reviewers": [self.contact(self.reviewer), self.contact(self.worker)],
        }
        self.provider = SimulatedWhatsAppProvider()
        self.ctx: Json = {
            "engine": client.app.state.engine,  # type: ignore[attr-defined]
            "whatsapp": self.provider,
            "core_client": httpx.AsyncClient(
                transport=httpx.MockTransport(self.respond), base_url="http://core"
            ),
            "job_try": 1,
        }

    @staticmethod
    def contact(user: CurrentUser) -> Json:
        return {"id": str(user.user_id), "phone": user.phone, "full_name": "Asha"}

    def respond(self, request: httpx.Request) -> httpx.Response:
        if request.url.path == "/internal/warranties/expiring":
            offset = int(request.url.params["offset"])
            limit = int(request.url.params["limit"])
            return httpx.Response(200, json=self.expiring[offset : offset + limit])
        if request.url.path == f"/internal/quote-checks/{self.quote_id}/notification-context":
            return httpx.Response(200, json=self.quote)
        assert request.url.path == f"/internal/jobs/{self.job_id}/notification-context"
        return httpx.Response(200, json=self.job)

    def run(self, task: Any, *args: Any, copies: int = 1) -> None:
        async def call() -> None:
            await asyncio.gather(
                *(task(self.ctx, "req-1", self.event_id, self.job_id, *args) for _ in range(copies))
            )

        assert self.client.portal is not None
        self.client.portal.call(call)

    def run_for_quote(self, task: Any) -> None:
        assert self.client.portal is not None
        self.client.portal.call(task, self.ctx, "req-1", self.quote_id)

    def check_warranties(self) -> None:
        assert self.client.portal is not None
        self.client.portal.call(worker.check_expiring_warranties, self.ctx)

    def inbox(self, user: CurrentUser, **params: Any) -> list[Json]:
        headers = {"Authorization": f"Bearer {create_access_token(user)}"}
        response = self.client.get("/notifications", params=params, headers=headers)
        assert response.status_code == 200, response.text
        return response.json()["items"]


@pytest.fixture
def world(client: TestClient) -> World:
    return World(client)


def test_proof_link_is_sent_once(world: World) -> None:
    world.run(worker.send_worker_proof_link, copies=4)
    world.run(worker.send_worker_proof_link)
    [message] = world.inbox(world.worker)
    assert (message["status"], message["template_name"]) == ("SENT", "worker_proof_link")
    assert message["payload_json"]["proof_link"] == "http://web.test/w/tok"
    assert message["recipient_phone"] == world.worker.phone
    assert message["provider_message_id"].startswith("sim_wa_")


def test_no_proof_link_once_proof_is_in(world: World) -> None:
    world.job["job_status"] = "PROOF_SUBMITTED"
    world.run(worker.send_worker_proof_link)
    assert world.inbox(world.worker) == []


def test_release_messages(world: World) -> None:
    with pytest.raises(Retry):
        world.run(worker.send_warranty_certificate)
    assert world.inbox(world.owner) == []
    world.job["warranty"] = world.warranty
    world.run(worker.send_warranty_certificate)
    [certificate] = world.inbox(world.owner)
    assert certificate["payload_json"]["certificate_code"] == "HC-WR-ABC234"

    world.run(worker.send_payout_receipt, 12_345_678, "out_1")
    [receipt] = world.inbox(world.worker)
    assert receipt["payload_json"]["amount"] == "₹1,23,456.78"


def test_failed_send_is_recorded_and_retried(world: World) -> None:
    async def refuse(*_: Any) -> str:
        raise ConnectionError("provider is down")

    working = world.provider.send_template
    world.provider.send_template = refuse  # type: ignore[method-assign]
    with pytest.raises(Retry):
        world.run(worker.send_worker_proof_link)
    assert [m["status"] for m in world.inbox(world.worker)] == ["FAILED"]
    world.provider.send_template = working  # type: ignore[method-assign]
    world.run(worker.send_worker_proof_link)
    assert [m["status"] for m in world.inbox(world.worker)] == ["SENT"]


def test_warranty_reminders(world: World, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(worker, "PAGE_SIZE", 2)
    world.expiring = [
        {
            "warranty_id": str(uuid4()), "certificate_code": f"HC-WR-{n}",
            "expires_at": "2027-02-01T10:00:00Z", "job_title": "x", "home_nickname": "Nest",
            "homeowner": world.contact(world.owner),
        }
        for n in range(5)
    ]
    world.check_warranties()
    world.check_warranties()  # The next day.
    assert len(world.inbox(world.owner, template_name="warranty_expiring")) == 5


def test_who_sees_notifications(world: World) -> None:
    world.run(worker.send_worker_proof_link)
    admin = CurrentUser(user_id=uuid4(), role="admin", phone="+910000000003")
    assert world.inbox(world.owner) == []
    assert str(world.worker.user_id) in {m["recipient_id"] for m in world.inbox(admin)}
    assert world.inbox(world.worker, status="FAILED") == []
    assert world.client.get("/notifications").status_code == 401


def test_reviewers_hear_of_a_new_quote(world: World) -> None:
    world.run_for_quote(worker.tell_reviewers_of_quote)
    world.run_for_quote(worker.tell_reviewers_of_quote)
    for reviewer in (world.reviewer, world.worker):
        [message] = world.inbox(reviewer)
        assert message["template_name"] == "quote_waiting"
        assert message["payload_json"]["link"] == f"http://web.test/reviews/{world.quote_id}"
        assert "Nest" not in str(message["payload_json"])


def test_no_message_for_a_quote_already_taken(world: World) -> None:
    world.quote["status"] = "IN_REVIEW"
    world.run_for_quote(worker.tell_reviewers_of_quote)
    assert world.inbox(world.reviewer) == []


def test_family_hears_of_the_verdict_and_reads_it(world: World) -> None:
    world.quote |= {"status": "VERDICT_READY", "result": "OVERPRICED"}
    world.run_for_quote(worker.tell_family_of_verdict)
    world.run_for_quote(worker.tell_family_of_verdict)
    [message] = world.inbox(world.owner)
    assert (message["template_name"], message["read_at"]) == ("quote_verdict", None)
    assert message["payload_json"]["verdict"] == "OVERPRICED"

    def unread(user: CurrentUser) -> int:
        headers = {"Authorization": f"Bearer {create_access_token(user)}"}
        return world.client.get("/notifications", headers=headers).json()["unread"]

    def read(user: CurrentUser) -> None:
        headers = {"Authorization": f"Bearer {create_access_token(user)}"}
        assert world.client.post("/notifications/read", headers=headers).status_code == 204

    read(world.worker)
    assert unread(world.owner) == 1
    read(world.owner)
    assert unread(world.owner) == 0
    assert world.inbox(world.owner)[0]["read_at"]
    assert world.client.post("/notifications/read").status_code == 401


async def test_quote_events_become_tasks() -> None:
    jobs: list[tuple[Any, ...]] = []

    class Queue:
        async def enqueue_job(self, *args: Any, _job_id: str) -> None:
            jobs.append(args)

    for kind, task in (
        ("quote.sent", "tell_reviewers_of_quote"),
        ("quote.verdict_ready", "tell_family_of_verdict"),
    ):
        event = QuoteCheckEvent(event_type=kind, quote_check_id=uuid4())  # type: ignore[arg-type]
        await worker.enqueue_for_quote(Queue(), event)  # type: ignore[arg-type]
        assert jobs[-1] == (task, event.request_id, str(event.quote_check_id))


async def test_events_become_tasks() -> None:
    class Queue:
        def __init__(self) -> None:
            self.jobs: list[tuple[Any, ...]] = []

        async def enqueue_job(self, name: str, *args: Any, _job_id: str) -> None:
            self.jobs.append((name, _job_id, args))

    common: Json = {
        "escrow_id": uuid4(), "job_id": uuid4(), "homeowner_id": uuid4(),
        "technician_id": uuid4(), "amount_minor": 120_000, "currency": "INR",
    }

    async def names(event: Any) -> list[str]:
        queue = Queue()
        await worker.enqueue_for_event(queue, event)  # type: ignore[arg-type]
        assert all(job_id.startswith(str(event.event_id)) for _, job_id, _ in queue.jobs)
        return [name for name, _, _ in queue.jobs]

    assert await names(EscrowFundedEvent(**common, payment_reference="p")) == [
        "send_worker_proof_link"
    ]
    assert await names(EscrowReleasedEvent(**common, payout_reference="p")) == [
        "send_warranty_certificate", "send_payout_receipt",
    ]
    assert await names(EscrowDisputedEvent(**common, raised_by=uuid4(), reason="x")) == []
    assert await names(EscrowRefundedEvent(**common, refund_reference="r", reason="x")) == []


def test_tasks_are_registered_by_name() -> None:
    assert {f.name for f in worker.WorkerSettings.functions} == {
        "send_worker_proof_link", "send_warranty_certificate", "send_payout_receipt",
        "process_quote_upload", "tell_reviewers_of_quote", "tell_family_of_verdict",
    }


@pytest.mark.parametrize(
    ("paise", "shown"), [(5, "₹0.05"), (99_900, "₹999.00"), (100_000, "₹1,000.00")]
)
def test_format_inr(paise: int, shown: str) -> None:
    assert worker.format_inr(paise) == shown
