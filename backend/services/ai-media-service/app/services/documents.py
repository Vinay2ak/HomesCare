"""Turns uploaded files into safe, small model inputs."""

import asyncio
from dataclasses import dataclass
from io import BytesIO

from PIL import Image, ImageOps, UnidentifiedImageError

from homecare_shared.exceptions import AppError

MAX_SIDE_PIXELS = 1600
MAX_IMAGE_PIXELS = 60_000_000
# Gemini accepts 20 MB per inline request, and base64 adds a third.
MAX_PDF_BYTES = 10 * 1024 * 1024


@dataclass(frozen=True)
class Document:
    data: bytes
    mime_type: str


async def prepare_document(data: bytes, content_type: str) -> Document:
    """Check the real content, whatever type was declared at upload."""
    if content_type == "application/pdf":
        if not data.startswith(b"%PDF-") or len(data) > MAX_PDF_BYTES:
            raise _unreadable("The PDF is damaged or larger than 10 MB")
        return Document(data, content_type)
    return Document(await asyncio.to_thread(_normalise_image, data), "image/jpeg")


def _normalise_image(data: bytes) -> bytes:
    """Re-encode at a lower resolution. This also drops EXIF data, such as GPS position."""
    try:
        with Image.open(BytesIO(data), formats=("JPEG", "PNG", "WEBP")) as image:
            if image.width * image.height > MAX_IMAGE_PIXELS:
                raise _unreadable("The photo has too many pixels")
            image.draft("RGB", (MAX_SIDE_PIXELS, MAX_SIDE_PIXELS))
            upright = ImageOps.exif_transpose(image).convert("RGB")
    except (UnidentifiedImageError, Image.DecompressionBombError, OSError, ValueError) as exc:
        raise _unreadable("The photo is damaged or not a JPEG, PNG or WebP image") from exc
    upright.thumbnail((MAX_SIDE_PIXELS, MAX_SIDE_PIXELS))
    output = BytesIO()
    upright.save(output, "JPEG", quality=85)
    return output.getvalue()


def _unreadable(message: str) -> AppError:
    return AppError(message, status_code=422, error_code="MEDIA_UNREADABLE")
