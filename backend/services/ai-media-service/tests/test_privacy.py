import asyncio
from typing import Any
from uuid import uuid4

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import AIDiagnosis
from app.services.notifications import Contact, send_notification
from app.services.whatsapp import SimulatedWhatsAppProvider
from app.workers import arq_worker as worker
from homecare_shared.auth import CurrentUser
from tests.test_media_and_ai import HOME, headers, make_image, ok
from tests.test_quote_media import Guest

Json = dict[str, Any]
PHONE = "+919812345678"


class World(Guest):
    """The quote's files, and an account with its own files and messages."""

    def __init__(self, client: TestClient) -> None:
        super().__init__(client)
        self.user = CurrentUser(user_id=uuid4(), role="homeowner", phone=PHONE)
        self.job_id = str(uuid4())
        self.asked: list[Json] = []
        self.done: list[str] = []

    def core(self, request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path == "/internal/erasures/collect":
            return httpx.Response(200, json=self.asked)
        if path.startswith("/internal/erasures/"):
            self.done.append(path.split("/")[3])
            return httpx.Response(204)
        return super().core(request)

    def call(self, function: Any, *args: Any) -> Any:
        return self.client.portal.call(function, *args)  # type: ignore[union-attr]

    def sql(self, statement: str, **params: Any) -> list[Any]:
        async def run() -> list[Any]:
            async with self.ctx["engine"].begin() as connection:
                result = await connection.execute(text(statement), params)
                return list(result) if result.returns_rows else []

        return self.call(run)

    def ask(self, **what: Any) -> str:
        task = {"id": str(uuid4()), "user_id": None, "job_ids": [], "quote_check_ids": []} | what
        self.asked = [task]
        return task["id"]

    def erase(self) -> None:
        self.call(worker.erase_personal_data, self.ctx)

    def add_account_data(self) -> None:
        body = {"purpose": "DIAGNOSIS", "content_type": "image/jpeg", "size_bytes": 10}
        ticket = ok(
            self.client.post("/media/presign-upload", json=body, headers=headers(self.user)), 201
        )
        self.storage.files[ticket["object_key"]] = b"photo"

        async def save() -> None:
            async with AsyncSession(self.ctx["engine"]) as session:
                session.add(
                    AIDiagnosis(
                        home_id=HOME, user_id=self.user.user_id, category="AC",
                        user_description="Water near the bed", photo_keys=[ticket["object_key"]],
                        result_json={}, confidence_score=0.5, model_used="test",
                    )
                )
                await session.commit()
            await send_notification(
                self.ctx["engine"], SimulatedWhatsAppProvider(),
                dedupe_key=str(uuid4()),
                recipient=Contact(id=self.user.user_id, phone=PHONE, full_name="Kamla"),
                template_name="quote_verdict", payload={"homeowner_name": "Kamla"},
            )

        self.call(save)

    def export(self) -> Json:
        return ok(self.client.get("/me/export", headers=headers(self.user)))


@pytest.fixture
def world(client: TestClient) -> World:
    return World(client)


def test_messages_are_not_readable_in_the_database(world: World) -> None:
    world.add_account_data()
    [log] = world.sql(
        "SELECT * FROM notification_logs WHERE recipient_id = :id", id=world.user.user_id
    )
    assert "Kamla" not in str(log) and PHONE not in str(log)


def test_files_of_one_quote(world: World) -> None:
    world.add(make_image())
    world.begin(make_image(), "QUOTE_PHOTO")  # Still on its way.
    world.add_account_data()
    other = len(world.export()["files"])
    task = world.ask(quote_check_ids=[world.quote_id])
    world.erase()
    assert world.files() == [] and world.storage.parts == {}
    assert len(world.storage.files) == other == 1  # Nobody else's.
    assert world.done == [task]


def test_a_whole_account(world: World) -> None:
    world.add_account_data()
    data = world.export()
    assert data["files"][0]["download_url"].startswith("http://public.test/")
    assert data["messages"][0]["payload_json"] == {"homeowner_name": "Kamla"}
    assert data["diagnoses"][0]["user_description"] == "Water near the bed"
    # Photos that a technician added through the link of a repair in this home.
    world.sql(
        "INSERT INTO media_objects (id, object_key, job_id, content_type, size_bytes, purpose, "
        "created_at) VALUES (:id, :key, :job, 'image/jpeg', 1, 'AFTER_PROOF', now())",
        id=uuid4(), key=f"after_proof/{world.job_id}/1.jpg", job=world.job_id,
    )
    world.storage.files[f"after_proof/{world.job_id}/1.jpg"] = b"photo"

    world.ask(user_id=str(world.user.user_id), job_ids=[world.job_id])
    world.erase()
    assert world.storage.files == {}
    assert world.export() == {"files": [], "diagnoses": [], "messages": []}


def test_a_failure_is_tried_again(world: World, monkeypatch: pytest.MonkeyPatch) -> None:
    world.add(make_image())
    world.ask(quote_check_ids=[world.quote_id])

    async def fail(keys: list[str]) -> None:
        raise ConnectionError

    with monkeypatch.context() as patch:
        patch.setattr(world.storage, "delete", fail)
        with pytest.raises(ConnectionError):
            world.erase()
    assert world.done == [] and len(world.files()) == 1
    world.erase()
    assert len(world.done) == 1 and world.storage.files == {}


def test_a_file_that_is_checked_while_it_is_deleted(world: World) -> None:
    ticket = world.begin(make_image())
    world.put(ticket, make_image())
    ok(world.client.post(world.url(f"/files/{ticket['id']}/complete")), 202)
    world.ask(quote_check_ids=[world.quote_id])
    upload_from = world.storage.upload_from

    async def upload_then_erase(*args: Any) -> None:
        await upload_from(*args)
        await worker.erase_personal_data(world.ctx)

    world.storage.upload_from = upload_then_erase  # type: ignore[method-assign]
    _, *args = next(iter(world.queue.jobs.values()))

    async def run() -> None:
        world.ctx["file_slot"] = asyncio.Semaphore(1)
        await worker.process_quote_upload(world.ctx, *args)

    world.call(run)
    assert world.storage.files == {} and world.files() == []


def test_old_messages_are_forgotten(world: World) -> None:
    world.add_account_data()
    world.sql(
        "UPDATE notification_logs SET created_at = now() - interval '181 days' "
        "WHERE recipient_id = :id", id=world.user.user_id,
    )
    world.erase()
    assert world.export()["messages"] == []
