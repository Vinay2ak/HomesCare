"""Addresses for the person without an account: signed, for one check, with an end.

A token holds the check, when the link ends, and a signature. A made-up or changed
one is refused before the database is asked. The database still has the last word:
a new link ends the old one, and the first phone that opens a link keeps it.
"""

import base64
import hmac
import secrets
from datetime import datetime
from uuid import UUID

from homecare_shared.crypto import sign

PURPOSE = "quote link"
# 16 bytes for the check, 4 for the end, and 4 random ones so that no two links are equal.
BODY_BYTES = 24
SIGNATURE_BYTES = 16


def _signature(body: bytes) -> bytes:
    return sign(PURPOSE, body)[:SIGNATURE_BYTES]


def new_link_token(quote_id: UUID, expires_at: datetime) -> str:
    end = int(expires_at.timestamp()).to_bytes(4, "big")
    body = quote_id.bytes + end + secrets.token_bytes(4)
    return base64.urlsafe_b64encode(body + _signature(body)).decode().rstrip("=")


def is_genuine(link_token: str) -> bool:
    try:
        data = base64.urlsafe_b64decode(link_token + "=" * (-len(link_token) % 4))
    except ValueError:
        return False
    body, signature = data[:BODY_BYTES], data[BODY_BYTES:]
    return hmac.compare_digest(signature, _signature(body))
