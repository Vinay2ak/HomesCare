"""AES-256-GCM for the columns that say who someone is, where they live and how to reach them.

The key is only in the environment, so a copy of the database alone does not give
the values away. Losing the key loses the values: keep it where the database is not.
"""

import base64
import hashlib
import hmac
import json
import secrets
from functools import lru_cache
from typing import Any

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from pydantic import Field, SecretStr
from sqlalchemy import Dialect, Text
from sqlalchemy.types import TypeDecorator

from homecare_shared.auth import AuthSettings

# Written before every value, so that a later key or method can be told apart.
VERSION = "v1"
NONCE_BYTES = 12


class CryptoSettings(AuthSettings):
    data_encryption_key: SecretStr = Field(min_length=32)


@lru_cache
def get_crypto_settings() -> CryptoSettings:
    return CryptoSettings()  # type: ignore[call-arg]  # populated from the environment


def _derive(purpose: str) -> bytes:
    """One 256-bit key for each purpose, all from the one secret."""
    secret = get_crypto_settings().data_encryption_key.get_secret_value().encode()
    return hmac.new(secret, f"homecare:{purpose}:{VERSION}".encode(), hashlib.sha256).digest()


def encrypt(plain: str, context: str) -> str:
    """`context` names the column: a value moved to another one cannot be read there."""
    nonce = secrets.token_bytes(NONCE_BYTES)
    sealed = AESGCM(_derive("encryption")).encrypt(nonce, plain.encode(), context.encode())
    return f"{VERSION}:{base64.b64encode(nonce + sealed).decode()}"


def decrypt(stored: str, context: str) -> str:
    version, _, encoded = stored.partition(":")
    if version != VERSION or not encoded:
        raise ValueError(f"{context} holds a value that is not encrypted")
    data = base64.b64decode(encoded)
    try:
        plain = AESGCM(_derive("encryption")).decrypt(
            data[:NONCE_BYTES], data[NONCE_BYTES:], context.encode()
        )
    except InvalidTag as exc:
        raise ValueError(f"{context} was changed, or encrypted with another key") from exc
    return plain.decode()


def phone_hash(phone: str) -> str:
    """To find a number without storing it readably. Keyed, because there are few numbers."""
    return hmac.new(_derive("phone lookup"), phone.encode(), hashlib.sha256).hexdigest()


def sign(purpose: str, message: bytes) -> bytes:
    return hmac.new(_derive(f"signature:{purpose}"), message, hashlib.sha256).digest()


class EncryptedText(TypeDecorator[str]):
    """Reads and writes plain text; the database only sees the encrypted form.

    Each write gives a different form, so a query can't compare this column.
    """

    impl = Text
    cache_ok = True

    def __init__(self, context: str) -> None:
        super().__init__()
        self.context = context

    def process_bind_param(self, value: str | None, dialect: Dialect) -> str | None:
        return None if value is None else encrypt(value, self.context)

    def process_result_value(self, value: str | None, dialect: Dialect) -> str | None:
        return None if value is None else decrypt(value, self.context)


class EncryptedJson(TypeDecorator[dict[str, Any]]):
    """The same for a JSON object."""

    impl = Text
    cache_ok = True

    def __init__(self, context: str) -> None:
        super().__init__()
        self.context = context

    def process_bind_param(self, value: dict[str, Any] | None, dialect: Dialect) -> str | None:
        return None if value is None else encrypt(json.dumps(value), self.context)

    def process_result_value(self, value: str | None, dialect: Dialect) -> dict[str, Any] | None:
        return None if value is None else json.loads(decrypt(value, self.context))
