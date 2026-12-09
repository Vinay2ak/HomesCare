import base64
import json
from collections.abc import Callable
from io import BytesIO
from typing import Any
from urllib.parse import parse_qs, urlsplit
from uuid import uuid4

import httpx
import pytest
from fastapi.testclient import TestClient
from PIL import Image
from pydantic import ValidationError

from app.config import Settings, get_settings
from app.models import RepairCategory
from app.services.mock_results import ASSET_LABEL, DIAGNOSES, INVOICE
from app.services.storage import MAX_UPLOAD_BYTES
from app.services.vision import GeminiVisionService
from homecare_shared.auth import CurrentUser, create_access_token
from homecare_shared.exceptions import ConflictError

Json = dict[str, Any]
HOME, ASSET = str(uuid4()), str(uuid4())


def make_image(size: tuple[int, int] = (3000, 2000), fmt: str = "JPEG") -> bytes:
    output = BytesIO()
    exif = Image.Exif()
    exif[0x010E] = "SECRET-LOCATION"
    Image.new("RGB", size, "red").save(output, fmt, exif=exif)
    return output.getvalue()


def headers(user: CurrentUser) -> dict[str, str]:
    return {"Authorization": f"Bearer {create_access_token(user)}"}


def ok(response: httpx.Response, status: int = 200) -> Any:
    assert response.status_code == status, response.text
    return response.json()


def error(response: httpx.Response) -> tuple[int, str]:
    return response.status_code, response.json()["error_code"]


@pytest.fixture
def user() -> CurrentUser:
    return CurrentUser(user_id=uuid4(), role="homeowner", phone="+910000000001")


@pytest.fixture
def stranger() -> CurrentUser:
    return CurrentUser(user_id=uuid4(), role="homeowner", phone="+910000000002")


@pytest.fixture
def files(client: TestClient) -> dict[str, bytes]:
    """What storage holds, by key."""
    stored: dict[str, bytes] = {}

    async def download(key: str) -> bytes:
        if key not in stored:
            raise ConflictError("missing", error_code="MEDIA_NOT_UPLOADED")
        return stored[key]

    client.app.state.storage.download = download  # type: ignore[attr-defined]

    def core(request: httpx.Request) -> httpx.Response:
        assert request.headers["Authorization"].startswith("Bearer ")
        if request.url.path == f"/homes/{HOME}":
            return httpx.Response(200, json={"assets": [{"id": ASSET}]})
        return httpx.Response(404, json={})

    client.app.state.core_client = httpx.AsyncClient(  # type: ignore[attr-defined]
        transport=httpx.MockTransport(core), base_url="http://core"
    )
    return stored


Upload = Callable[..., str]


@pytest.fixture
def upload(client: TestClient, files: dict[str, bytes], user: CurrentUser) -> Upload:
    def send(
        data: bytes | None = None, content_type: str = "image/jpeg", purpose: str = "DIAGNOSIS"
    ) -> str:
        data = make_image() if data is None else data
        body = {"purpose": purpose, "content_type": content_type, "size_bytes": len(data)}
        key = ok(client.post("/media/presign-upload", json=body, headers=headers(user)), 201)
        files[key["object_key"]] = data
        return key["object_key"]

    return send


def diagnose_body(key: str, **change: Any) -> Json:
    return {
        "home_id": HOME, "asset_id": ASSET, "category": "AC",
        "description": "AC is not cooling", "photo_keys": [key],
    } | change


class FakeGemini:
    """Answers the SDK's HTTP calls and records them."""

    def __init__(self, client: TestClient, answer: str, status: int = 200) -> None:
        self.requests: list[Json] = []
        self.url = ""

        def handle(request: httpx.Request) -> httpx.Response:
            self.url = str(request.url)
            self.requests.append(json.loads(request.content))
            if status != 200:
                return httpx.Response(status, json={"error": {"message": "bad key k-123"}})
            content = {"role": "model", "parts": [{"text": answer}]}
            return httpx.Response(
                200,
                json={
                    "candidates": [{"content": content, "finishReason": "STOP"}],
                    "modelVersion": "gemini-served",
                },
            )

        client.app.state.vision = GeminiVisionService(  # type: ignore[attr-defined]
            "key", "gemini-asked", transport=httpx.MockTransport(handle)
        )


def test_presign_upload(client: TestClient, user: CurrentUser) -> None:
    body = {"purpose": "BEFORE_PROOF", "content_type": "image/png", "size_bytes": 1234}
    result = ok(client.post("/media/presign-upload", json=body, headers=headers(user)), 201)
    assert result["object_key"].startswith(f"before_proof/{user.user_id}/")
    assert result["object_key"].endswith(".png")
    url = urlsplit(result["upload_url"])
    assert url.netloc == "public.test"
    assert url.path == f"/homecare-media/{result['object_key']}"
    query = parse_qs(url.query)
    assert query["X-Amz-SignedHeaders"] == ["content-length;content-type;host"]
    assert query["X-Amz-Expires"] == [str(result["expires_in"])]


@pytest.mark.parametrize(
    "change",
    [
        {"content_type": "image/svg+xml"}, {"content_type": "text/html"}, {"size_bytes": 0},
        {"size_bytes": MAX_UPLOAD_BYTES + 1}, {"purpose": "../x"},
    ],
)
def test_presign_upload_rejects(client: TestClient, user: CurrentUser, change: Json) -> None:
    body = {"purpose": "INVOICE", "content_type": "image/png", "size_bytes": 1} | change
    assert client.post("/media/presign-upload", json=body, headers=headers(user)).status_code == 422


def test_presign_download(client: TestClient, user: CurrentUser, upload: Upload) -> None:
    keys = [upload(), upload()]
    url = "/media/presign-download"
    result = ok(client.post(url, json={"object_keys": keys}, headers=headers(user)))
    assert [d["object_key"] for d in result["downloads"]] == keys
    unknown = client.post(url, json={"object_keys": [keys[0], "a/b.jpg"]}, headers=headers(user))
    assert unknown.status_code == 404
    assert unknown.json()["details"] == {"object_keys": ["a/b.jpg"]}
    assert client.post(url, json={"object_keys": keys}).status_code == 401


def test_diagnose_in_mock_mode(
    client: TestClient, user: CurrentUser, stranger: CurrentUser, upload: Upload
) -> None:
    body = diagnose_body(upload())
    result = ok(client.post("/ai/diagnose", json=body, headers=headers(user)), 201)
    assert result["model_used"] == "mock"
    assert "not a quote" in result["estimated_cost_band_inr"]["disclaimer"]
    assert 3 <= len(result["questions_to_ask_technician"]) <= 4
    url = f"/ai/diagnoses/{result['diagnosis_id']}"
    assert ok(client.get(url, headers=headers(user))) == result
    assert client.get(url, headers=headers(stranger)).status_code == 404
    admin = CurrentUser(user_id=uuid4(), role="admin", phone="+910000000003")
    ok(client.get(url, headers=headers(admin)))


def test_every_category_has_a_mock() -> None:
    assert set(DIAGNOSES) == set(RepairCategory)


def test_diagnose_access(
    client: TestClient, user: CurrentUser, stranger: CurrentUser, upload: Upload
) -> None:
    key = upload()

    def send(who: CurrentUser, **change: Any) -> int:
        body = diagnose_body(key, **change)
        return client.post("/ai/diagnose", json=body, headers=headers(who)).status_code

    assert send(stranger) == 404  # Not their photo.
    assert send(user, home_id=str(uuid4())) == 404
    assert send(user, asset_id=str(uuid4())) == 404
    assert client.post("/ai/diagnose", json=diagnose_body(key)).status_code == 401


def test_bad_files(
    client: TestClient, user: CurrentUser, files: dict[str, bytes], upload: Upload
) -> None:
    def send(key: str) -> tuple[int, str]:
        return error(client.post("/ai/diagnose", json=diagnose_body(key), headers=headers(user)))

    assert send(upload(b"<html>not a photo")) == (422, "MEDIA_UNREADABLE")
    assert send(upload(make_image()[:500])) == (422, "MEDIA_UNREADABLE")
    assert send(upload(b"%PDF-1.7", "application/pdf")) == (422, "UNSUPPORTED_MEDIA")
    key = upload()
    del files[key]
    assert send(key) == (409, "MEDIA_NOT_UPLOADED")


def test_gemini_diagnosis(client: TestClient, user: CurrentUser, upload: Upload) -> None:
    gemini = FakeGemini(client, DIAGNOSES[RepairCategory.GEYSER].model_dump_json())
    body = diagnose_body(upload(), category="GEYSER", description="No hot water")
    result = ok(client.post("/ai/diagnose", json=body, headers=headers(user)), 201)
    assert result["model_used"] == "gemini-served"
    assert result["confidence_score"] == 0.7

    assert "models/gemini-asked:generateContent" in gemini.url
    [request] = gemini.requests
    assert "Indian rupees" in request["systemInstruction"]["parts"][0]["text"]
    config = request["generationConfig"]
    schema = config["responseSchema"]
    assert config["responseMimeType"] == "application/json"
    assert "questions_to_ask_technician" in schema["required"]
    photo, text = request["contents"][0]["parts"]
    assert "No hot water" in text["text"]
    sent = base64.urlsafe_b64decode(photo["inlineData"]["data"])
    assert b"SECRET-LOCATION" not in sent
    assert max(Image.open(BytesIO(sent)).size) == 1600


@pytest.mark.parametrize(
    ("answer", "status", "expected"),
    [
        ("", 200, (502, "AI_INVALID_RESPONSE")),
        ('{"likely_causes": []}', 200, (502, "AI_INVALID_RESPONSE")),
        ("", 400, (503, "AI_UNAVAILABLE")),
        ("", 429, (503, "AI_UNAVAILABLE")),
    ],
)
def test_gemini_failures(
    client: TestClient, user: CurrentUser, upload: Upload,
    answer: str, status: int, expected: tuple[int, str],
) -> None:
    FakeGemini(client, answer, status)
    response = client.post("/ai/diagnose", json=diagnose_body(upload()), headers=headers(user))
    assert error(response) == expected
    assert "k-123" not in response.text


def test_extract_invoice(
    client: TestClient, user: CurrentUser, stranger: CurrentUser, upload: Upload
) -> None:
    url, body = "/ai/extract-invoice", {"object_key": upload(b"%PDF-1.7 x", "application/pdf", "INVOICE")}
    mock = ok(client.post(url, json=body, headers=headers(stranger)))
    assert (mock["total_inr"], mock["model_used"]) == (1249, "mock")
    assert sum(item["price_inr"] for item in mock["line_items"]) == mock["total_inr"]

    answer = INVOICE.model_dump() | {"bill_date": "14/11/26", "vendor_name": None}
    gemini = FakeGemini(client, json.dumps(answer))
    result = ok(client.post(url, json=body, headers=headers(user)))
    assert (result["bill_date"], result["vendor_name"]) == (None, None)
    part = gemini.requests[0]["contents"][0]["parts"][0]
    assert part["inlineData"]["mime_type"] == "application/pdf"


def test_extract_asset_label(
    client: TestClient, user: CurrentUser, stranger: CurrentUser, upload: Upload
) -> None:
    url, body = "/ai/extract-asset-label", {"object_key": upload(make_image(fmt="PNG"), "image/png")}
    assert ok(client.post(url, json=body, headers=headers(user)))["brand"] == "Voltas"
    assert client.post(url, json=body, headers=headers(stranger)).status_code == 404
    FakeGemini(client, ASSET_LABEL.model_dump_json())
    assert ok(client.post(url, json=body, headers=headers(user)))["manufacturing_year"] == 2024


def test_hourly_limit(
    client: TestClient, user: CurrentUser, upload: Upload, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(get_settings(), "ai_requests_per_hour", 1)
    body = diagnose_body(upload())
    ok(client.post("/ai/diagnose", json=body, headers=headers(user)), 201)
    limited = client.post("/ai/diagnose", json=body, headers=headers(user))
    assert error(limited) == (429, "AI_LIMIT_REACHED")
    assert 0 < int(limited.headers["Retry-After"]) <= 3600


def test_production_needs_a_key_or_explicit_mock() -> None:
    production = get_settings().model_dump() | {"environment": "production"}
    with pytest.raises(ValidationError, match="GEMINI_API_KEY"):
        Settings(**production)
    assert Settings(**production | {"ai_mock_mode": True}).use_mock_ai


def test_worker_link_uploads(
    client: TestClient, files: dict[str, bytes], upload: Upload, monkeypatch: pytest.MonkeyPatch
) -> None:
    strangers_bill = upload(purpose="INVOICE")
    job_id, link = str(uuid4()), {"can_submit_proof": True}

    def core(request: httpx.Request) -> httpx.Response:
        assert request.headers["X-Internal-Service-Key"]
        if json.loads(request.content)["worker_magic_token"] != "good":
            return httpx.Response(404, json={})
        return httpx.Response(200, json={"job_id": job_id, **link})

    client.app.state.core_client = httpx.AsyncClient(  # type: ignore[attr-defined]
        transport=httpx.MockTransport(core), base_url="http://core"
    )
    monkeypatch.setattr("app.routers.media.MAX_UPLOADS_PER_JOB", 2)

    def send(token: str = "good", purpose: str = "AFTER_PROOF") -> httpx.Response:
        body = {"purpose": purpose, "content_type": "image/jpeg", "size_bytes": 10}
        return client.post(f"/media/worker-link/{token}/presign-upload", json=body)

    photo = ok(send(), 201)["object_key"]
    assert photo.startswith(f"after_proof/{job_id}/")
    assert send("bad").status_code == 404
    assert send(purpose="DIAGNOSIS").status_code == 422
    bill = ok(send(purpose="INVOICE"), 201)["object_key"]
    assert error(send()) == (429, "UPLOAD_LIMIT_REACHED")

    def read(key: str, token: str = "good") -> httpx.Response:
        return client.post(f"/ai/worker-link/{token}/extract-invoice", json={"object_key": key})

    files[bill] = make_image()
    monkeypatch.setattr(get_settings(), "ai_requests_per_hour", 1)
    assert read(bill, "bad").status_code == 404
    # Neither someone else's bill nor a photo that is not a bill.
    assert read(strangers_bill).status_code == read(photo).status_code == 404
    assert ok(read(bill))["total_inr"] == 1249
    assert error(read(bill)) == (429, "AI_LIMIT_REACHED")

    link["can_submit_proof"] = False
    assert error(read(bill)) == (409, "PROOF_CLOSED")
    assert error(send()) == (409, "PROOF_CLOSED")
