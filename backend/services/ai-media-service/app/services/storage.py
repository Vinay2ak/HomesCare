"""S3-compatible storage: MinIO locally, Cloudflare R2 in production."""

import asyncio
from uuid import UUID, uuid4

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError

from app.config import Settings
from app.models import MediaPurpose
from homecare_shared.exceptions import AppError, ConflictError

MAX_UPLOAD_BYTES = 15 * 1024 * 1024
UPLOAD_URL_SECONDS = 600
DOWNLOAD_URL_SECONDS = 300
EXTENSIONS = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "video/mp4": "mp4",
    "application/pdf": "pdf",
}


def build_object_key(purpose: MediaPurpose, owner_id: UUID, content_type: str) -> str:
    """`owner_id` is the user, or the job for uploads through a worker's link."""
    return f"{purpose.lower()}/{owner_id}/{uuid4()}.{EXTENSIONS[content_type]}"


class StorageService:
    def __init__(self, settings: Settings) -> None:
        self._bucket = settings.s3_bucket_name

        def client(endpoint_url: str):  # type: ignore[no-untyped-def]  # boto3 has no types
            return boto3.client(
                "s3",
                endpoint_url=endpoint_url,
                aws_access_key_id=settings.s3_access_key.get_secret_value(),
                aws_secret_access_key=settings.s3_secret_key.get_secret_value(),
                region_name=settings.s3_region,
                config=Config(
                    signature_version="s3v4",
                    s3={"addressing_style": "path"},
                    connect_timeout=5,
                    read_timeout=20,
                    # By default boto3 signs a checksum that browsers do not send.
                    request_checksum_calculation="when_required",
                    response_checksum_validation="when_required",
                ),
            )

        self._internal = client(settings.s3_endpoint_url)
        # Signatures cover the host, so URLs must be signed for the host clients use.
        self._public = client(settings.s3_public_endpoint_url)

    def presign_upload(self, key: str, content_type: str, size_bytes: int) -> str:
        """Type and size are signed, so storage rejects an upload that differs."""
        return self._public.generate_presigned_url(
            "put_object",
            Params={
                "Bucket": self._bucket,
                "Key": key,
                "ContentType": content_type,
                "ContentLength": size_bytes,
            },
            ExpiresIn=UPLOAD_URL_SECONDS,
        )

    def presign_download(self, key: str) -> str:
        return self._public.generate_presigned_url(
            "get_object", Params={"Bucket": self._bucket, "Key": key}, ExpiresIn=DOWNLOAD_URL_SECONDS
        )

    async def download(self, key: str) -> bytes:
        return await asyncio.to_thread(self._download, key)

    def _download(self, key: str) -> bytes:
        try:
            response = self._internal.get_object(Bucket=self._bucket, Key=key)
            with response["Body"] as body:
                data: bytes = body.read(MAX_UPLOAD_BYTES + 1)
        except ClientError as exc:
            if exc.response["Error"]["Code"] in ("NoSuchKey", "404"):
                raise ConflictError(
                    "The file has not been uploaded yet",
                    error_code="MEDIA_NOT_UPLOADED",
                    details={"object_key": key},
                ) from exc
            raise _unavailable() from exc
        except BotoCoreError as exc:
            raise _unavailable() from exc
        if len(data) > MAX_UPLOAD_BYTES:
            raise AppError("The file is too large", status_code=413, error_code="MEDIA_TOO_LARGE")
        return data


def _unavailable() -> AppError:
    return AppError(
        "File storage is unavailable. Try again.",
        status_code=503,
        error_code="STORAGE_UNAVAILABLE",
    )
