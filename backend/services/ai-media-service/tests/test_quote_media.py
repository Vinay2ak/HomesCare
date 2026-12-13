import asyncio
import json
import subprocess
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit
from uuid import UUID, uuid4

import httpx
import pytest
from arq import Retry
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.services.storage import PART_BYTES, StorageService
from app.workers import arq_worker as worker
from homecare_shared.auth import CurrentUser, create_access_token
from tests.test_media_and_ai import error, headers, make_image, ok

Json = dict[str, Any]
PHONE = "p" * 43


class FakeStorage(StorageService):
    """Signs real addresses, but keeps the files in memory."""

    def __init__(self, real: StorageService) -> None:
        self._public, self._bucket = real._public, real._bucket
        self.files: dict[str, bytes] = {}
        self.parts: dict[str, dict[int, bytes]] = {}

    async def create_multipart(self, key: str, content_type: str) -> str:
        self.parts[key] = {}
        return "upload-1"

    async def list_parts(self, key: str, upload_id: str) -> dict[int, str] | None:
        return {n: f"tag-{n}" for n in self.parts[key]} if key in self.parts else None

    async def complete_multipart(self, key: str, upload_id: str, parts: dict[int, str]) -> None:
        self.files[key] = b"".join(data for _, data in sorted(self.parts.pop(key).items()))

    async def abort_multipart(self, key: str, upload_id: str) -> None:
        self.parts.pop(key, None)

    async def download_to(self, key: str, target: Path) -> None:
        target.write_bytes(self.files[key])

    async def upload_from(self, source: Path, key: str, content_type: str) -> None:
        self.files[key] = source.read_bytes()

    async def delete(self, keys: list[str]) -> None:
        for key in keys:
            self.files.pop(key, None)


class Queue:
    def __init__(self) -> None:
        self.jobs: dict[str, tuple[Any, ...]] = {}

    async def enqueue_job(self, name: str, *args: Any, _job_id: str) -> None:
        self.jobs.setdefault(_job_id, (name, *args))

    async def aclose(self) -> None: ...


class Guest:
    """A phone that opened a quote link, with core-api and the worker played by the test."""

    def __init__(self, client: TestClient) -> None:
        self.client = client
        self.quote_id = str(uuid4())
        self.owner = CurrentUser(user_id=uuid4(), role="homeowner", phone="+910000000001")
        self.registered: dict[str, Json] = {}
        self.closed = self.core_down = False
        state = client.app.state  # type: ignore[attr-defined]
        self.storage = state.storage = FakeStorage(state.storage)
        self.queue = state.queue = Queue()
        state.core_client = httpx.AsyncClient(
            transport=httpx.MockTransport(self.core), base_url="http://core"
        )
        self.ctx: Json = {
            "engine": state.engine, "storage": self.storage, "core_client": state.core_client,
            "job_try": 1,
        }

    def core(self, request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if self.core_down:
            return httpx.Response(503)
        if path == f"/reviews/{self.quote_id}":
            return httpx.Response(200, json={"files": list(self.registered.values())})
        if path == f"/quote-checks/{self.quote_id}":
            token = create_access_token(self.owner)
            if request.headers["Authorization"].split(".")[1] != token.split(".")[1]:
                return httpx.Response(404, json={"message": "none", "error_code": "NOT_FOUND"})
            return httpx.Response(200, json={"files": list(self.registered.values())})
        assert request.headers["X-Internal-Service-Key"]
        if self.closed:
            body = {"message": "sent", "error_code": "INVALID_QUOTE_STATUS"}
            return httpx.Response(409, json=body)
        if path == "/internal/quote-uploads/resolve":
            if PHONE not in request.content.decode():
                return httpx.Response(404, json={"message": "none", "error_code": "NOT_FOUND"})
            return httpx.Response(200, json={"quote_check_id": self.quote_id})
        files = f"/internal/quote-checks/{self.quote_id}/files"
        if request.method == "PUT" and path == files:
            body = json.loads(request.content)
            self.registered[body["purpose"]] = body
            return httpx.Response(204)
        if request.method == "DELETE" and path.startswith(files):
            upload_id = path.rsplit("/", 1)[1]
            self.registered = {k: v for k, v in self.registered.items() if v["id"] != upload_id}
            return httpx.Response(204)
        raise AssertionError(path)

    def url(self, path: str = "/files", phone: str = PHONE) -> str:
        return f"/media/quote-upload/{phone}{path}"

    def begin(
        self, data: bytes, purpose: str = "GAUGE_PHOTO", kind: str = "image/jpeg", **extra: Any
    ) -> Json:
        body = {"purpose": purpose, "content_type": kind, "size_bytes": len(data)} | extra
        return ok(self.client.post(self.url(), json=body), 201)

    def put(self, ticket: Json, data: bytes, only: set[int] | None = None) -> None:
        """What storage does when the phone sends the missing pieces."""
        for part in ticket["missing_parts"]:
            number = part["number"]
            if only is None or number in only:
                key = urlsplit(part["upload_url"]).path.split("/", 2)[2]
                start = (number - 1) * ticket["part_bytes"]
                self.storage.parts[key][number] = data[start : start + ticket["part_bytes"]]

    def complete(self, ticket: Json) -> httpx.Response:
        return self.client.post(self.url(f"/files/{ticket['id']}/complete"))

    def work(self) -> None:
        jobs, self.queue.jobs = self.queue.jobs, {}
        for name, *args in jobs.values():

            async def run(name: str = name, args: list[Any] = args) -> None:
                await getattr(worker, name)(self.ctx | {"file_slot": asyncio.Semaphore(1)}, *args)

            self.client.portal.call(run)  # type: ignore[union-attr]

    def add(self, data: bytes, *args: Any, **extra: Any) -> Json:
        ticket = self.begin(data, *args, **extra)
        self.put(ticket, data)
        ok(self.complete(ticket), 202)
        self.work()
        return next(f for f in self.files() if f["id"] == ticket["id"])

    def files(self) -> list[Json]:
        return ok(self.client.get(self.url()))


@pytest.fixture
def guest(client: TestClient) -> Guest:
    return Guest(client)


def make_clip(path: Path, *arguments: str, seconds: int = 2, size: str = "640x360") -> bytes:
    subprocess.run(
        [
            "ffmpeg", "-v", "error", "-y",
            "-f", "lavfi", "-i", f"testsrc=size={size}:rate=10:duration={seconds}",
            "-f", "lavfi", "-i", f"sine=duration={seconds}",
            "-metadata", "location=+18.5204+073.8567/", "-metadata", "title=SECRET-PLACE",
            *arguments, str(path),
        ],
        check=True,
    )
    return path.read_bytes()


H264 = ("-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac")


def probe(data: bytes, path: Path) -> str:
    path.write_bytes(data)
    return subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "stream=codec_name,width,height:format_tags",
         "-of", "csv=p=0", str(path)],
        check=True, capture_output=True, text=True,
    ).stdout


def test_photo_becomes_a_clean_copy(guest: Guest) -> None:
    raw = make_image()
    assert b"SECRET-LOCATION" in raw
    file = guest.add(raw)
    assert (file["status"], file["is_live"]) == ("READY", False)
    assert file["thumb_url"]
    # The original, with its metadata, is gone.
    assert sorted(key.rsplit("/", 1)[1] for key in guest.storage.files) == ["copy.jpg", "thumb.jpg"]
    assert all(b"SECRET-LOCATION" not in data for data in guest.storage.files.values())
    assert guest.registered["GAUGE_PHOTO"]["id"] == file["id"]


def test_live_code_works_once(guest: Guest) -> None:
    code = ok(guest.client.post(guest.url("/capture-code")), 201)["code"]
    assert guest.add(make_image(), capture_code=code)["is_live"] is True
    assert guest.registered["GAUGE_PHOTO"]["capture_code"] == code
    assert guest.add(make_image(), capture_code=code)["is_live"] is False


def test_sending_continues_with_the_missing_piece(guest: Guest) -> None:
    data = bytes(2 * PART_BYTES + 10)
    ticket = guest.begin(data, "FAULT_CLIP", "video/mp4")
    assert [p["number"] for p in ticket["missing_parts"]] == [1, 2, 3]
    assert "X-Amz-SignedHeaders=content-length%3Bhost" in ticket["missing_parts"][0]["upload_url"]
    guest.put(ticket, data, only={1, 3})
    assert error(guest.complete(ticket)) == (409, "UPLOAD_INCOMPLETE")
    again = ok(guest.client.get(guest.url(f"/files/{ticket['id']}")))
    assert [p["number"] for p in again["missing_parts"]] == [2]
    guest.put(again, data)
    assert ok(guest.complete(ticket), 202)["status"] == "PROCESSING"
    ok(guest.complete(ticket), 202)
    assert len(guest.queue.jobs) == 1


def test_complete_after_a_lost_save(guest: Guest) -> None:
    """Storage joined the pieces, but the answer never reached the database."""
    data = make_image()
    ticket = guest.begin(data)
    guest.put(ticket, data)
    [key] = guest.storage.parts
    guest.storage.files[key] = b"".join(guest.storage.parts.pop(key).values())
    assert ok(guest.client.get(guest.url(f"/files/{ticket['id']}")))["missing_parts"] == []
    ok(guest.complete(ticket), 202)
    guest.work()
    assert guest.files()[0]["status"] == "READY"


@pytest.mark.parametrize(
    ("arguments", "name", "kind", "expected"),
    [
        (H264, "a.mp4", "video/mp4", "h264,640,360"),
        (("-c:v", "libvpx", "-c:a", "libopus"), "a.webm", "video/webm", "h264,640,360"),
    ],
)
def test_clip_becomes_a_playable_copy(
    guest: Guest, tmp_path: Path, arguments: tuple[str, ...], name: str, kind: str, expected: str
) -> None:
    raw = make_clip(tmp_path / name, *arguments)
    assert b"SECRET-PLACE" in raw
    assert guest.add(raw, "FAULT_CLIP", kind)["status"] == "READY"
    copy = next(data for key, data in guest.storage.files.items() if key.endswith("copy.mp4"))
    details = probe(copy, tmp_path / "copy.mp4")
    assert expected in details and "aac" in details
    assert b"SECRET-PLACE" not in copy and b"+18.5204" not in copy


def test_large_clip_is_made_smaller(guest: Guest, tmp_path: Path) -> None:
    raw = make_clip(tmp_path / "a.mp4", *H264, seconds=1, size="1080x1920")
    assert guest.add(raw, "FAULT_CLIP", "video/mp4")["status"] == "READY"
    copy = next(data for key, data in guest.storage.files.items() if key.endswith("copy.mp4"))
    assert "h264,720,1280" in probe(copy, tmp_path / "copy.mp4")


def test_refused_files(guest: Guest, tmp_path: Path) -> None:
    assert guest.add(b"<script>not a photo</script>")["error_code"] == "MEDIA_UNREADABLE"
    assert guest.add(b"nothing", "FAULT_CLIP", "video/mp4")["error_code"] == "MEDIA_UNREADABLE"
    long = make_clip(tmp_path / "long.mp4", *H264, seconds=40, size="64x64")
    assert guest.add(long, "FAULT_CLIP", "video/mp4")["error_code"] == "CLIP_TOO_LONG"
    assert guest.storage.files == {} and guest.registered == {}

    def status(purpose: str, kind: str, size: int) -> int:
        body = {"purpose": purpose, "content_type": kind, "size_bytes": size}
        return guest.client.post(guest.url(), json=body).status_code

    assert status("FAULT_CLIP", "image/jpeg", 10) == 422
    assert status("QUOTE_PHOTO", "video/mp4", 10) == 422
    assert status("QUOTE_PHOTO", "image/jpeg", 10 * 1024 * 1024 + 1) == 422
    assert status("FAULT_CLIP", "video/mp4", 30 * 1024 * 1024 + 1) == 422


def test_a_new_file_replaces_the_old_one(guest: Guest) -> None:
    first, second = guest.add(make_image()), guest.add(make_image())
    assert [file["id"] for file in guest.files()] == [second["id"]]
    assert all(second["id"] in key for key in guest.storage.files)
    assert guest.client.delete(guest.url(f"/files/{first['id']}")).status_code == 404
    assert guest.client.delete(guest.url(f"/files/{second['id']}")).status_code == 204
    assert guest.files() == [] and guest.storage.files == {} and guest.registered == {}


def test_quote_sent_while_a_file_is_checked(guest: Guest) -> None:
    data = make_image()
    ticket = guest.begin(data)
    guest.put(ticket, data)
    ok(guest.complete(ticket), 202)
    guest.closed = True
    guest.work()
    assert guest.storage.files == {}
    assert error(guest.client.get(guest.url())) == (409, "INVALID_QUOTE_STATUS")


def test_worker_retries_then_gives_up(guest: Guest) -> None:
    data = make_image()
    ticket = guest.begin(data)
    guest.put(ticket, data)
    ok(guest.complete(ticket), 202)
    jobs = dict(guest.queue.jobs)
    guest.core_down = True
    with pytest.raises(Retry):
        guest.work()
    guest.queue.jobs = jobs
    guest.ctx["job_try"] = worker.MAX_FILE_TRIES
    guest.work()
    guest.core_down = False
    assert guest.files()[0]["error_code"] == "PROCESSING_FAILED"
    assert not [key for key in guest.storage.files if "raw" in key]


def test_only_the_family_and_reviewers_get_addresses(guest: Guest) -> None:
    file = guest.add(make_image())
    url = f"/media/quote-checks/{guest.quote_id}/files"
    [found] = ok(guest.client.get(url, headers=headers(guest.owner)))["files"]
    assert UUID(found["id"]) == UUID(file["id"])
    assert "X-Amz-Expires=300" in found["url"] and "/copy.jpg?" in found["url"]
    stranger = CurrentUser(user_id=uuid4(), role="homeowner", phone="+910000000009")
    assert guest.client.get(url, headers=headers(stranger)).status_code == 404
    reviewer = CurrentUser(user_id=uuid4(), role="reviewer", phone="+910000000005")
    assert len(ok(guest.client.get(url, headers=headers(reviewer)))["files"]) == 1
    assert guest.client.get(url).status_code in (401, 403)
    assert guest.client.get(guest.url(phone="q" * 43)).status_code == 404


def test_clean_up(guest: Guest) -> None:
    ready = guest.add(make_image())
    left = guest.begin(make_image(), "QUOTE_PHOTO")

    async def run() -> None:
        async with guest.ctx["engine"].begin() as connection:
            await connection.execute(
                text("UPDATE quote_uploads SET created_at = now() - interval '4 days'"
                     " WHERE quote_check_id = :id"),
                {"id": guest.quote_id},
            )
        await worker.clean_up_quote_files(guest.ctx)

    guest.client.portal.call(run)  # type: ignore[union-attr]
    by_id = {file["id"]: file for file in guest.files()}
    assert by_id[ready["id"]]["status"] == "READY"
    assert by_id[left["id"]]["error_code"] == "ABANDONED"
    assert len(guest.storage.files) == 2 and guest.storage.parts == {}


def test_upload_limit(guest: Guest, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("app.routers.quote_media.MAX_UPLOADS_PER_QUOTE", 1)
    guest.begin(b"x")
    body = {"purpose": "GAUGE_PHOTO", "content_type": "image/jpeg", "size_bytes": 1}
    assert error(guest.client.post(guest.url(), json=body)) == (429, "UPLOAD_LIMIT_REACHED")
