"""The second step of a staff login: a six-digit code from an authenticator app (RFC 6238).

After the code by SMS, staff get a ticket instead of a session. The ticket and a code
from their app then give the session. Their first ticket also holds the new secret,
which is saved on the account once a code proves that the app has it.
"""

import base64
import hashlib
import hmac
import secrets
import struct
import time
from urllib.parse import quote, urlencode
from uuid import UUID

from redis.asyncio import Redis
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import AuditAction, AuditEvent, User
from app.schemas import TwoStepOut
from homecare_shared.crypto import decrypt, encrypt
from homecare_shared.exceptions import UnauthorizedError

STEP_SECONDS = 30
TICKET_SECONDS = 600
MAX_ATTEMPTS = 5
ISSUER = "HomeCare"
_TICKET_SECRET = "two-step.ticket"


def new_secret() -> str:
    return base64.b32encode(secrets.token_bytes(20)).decode()


def code_at(secret: str, step: int) -> str:
    digest = hmac.new(base64.b32decode(secret), struct.pack(">Q", step), hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    number: int = struct.unpack(">I", digest[offset : offset + 4])[0] & 0x7FFFFFFF
    return f"{number % 1_000_000:06d}"


def matching_step(secret: str, code: str, last_step: int | None) -> int | None:
    """The time step that the code belongs to. One before and after allow for a wrong clock."""
    now = int(time.time()) // STEP_SECONDS
    found = None
    for step in (now - 1, now, now + 1):
        if hmac.compare_digest(code_at(secret, step), code) and step > (last_step or 0):
            found = step
    return found


def _app_address(secret: str, phone: str) -> str:
    """What the QR code holds."""
    label = quote(f"{ISSUER}:{phone}")
    return f"otpauth://totp/{label}?{urlencode({'secret': secret, 'issuer': ISSUER})}"


def _key(ticket: str) -> str:
    return f"core:two-step:{hashlib.sha256(ticket.encode()).hexdigest()}"


async def start(redis: Redis, user: User) -> TwoStepOut:
    ticket = secrets.token_urlsafe(32)
    fields = {"user_id": str(user.id), "attempts": "0"}
    secret = None
    if user.totp_secret is None:
        secret = new_secret()
        fields["secret"] = encrypt(secret, _TICKET_SECRET)
    async with redis.pipeline(transaction=True) as pipe:
        pipe.hset(_key(ticket), mapping=fields)
        pipe.expire(_key(ticket), TICKET_SECONDS)
        await pipe.execute()
    return TwoStepOut(
        ticket=ticket,
        secret=secret,
        app_address=_app_address(secret, user.phone or "") if secret else None,
    )


async def finish(redis: Redis, session: AsyncSession, ticket: str, code: str) -> User:
    """The caller commits."""
    key = _key(ticket)
    # Counted before comparing, so parallel guesses cannot exceed the limit.
    attempts = await redis.hincrby(key, "attempts", 1)
    saved = await redis.hgetall(key)
    if "user_id" not in saved or attempts > MAX_ATTEMPTS:
        await redis.delete(key)
        raise UnauthorizedError("Log in again from the start", error_code="TWO_STEP_ENDED")
    user = await session.get(User, UUID(saved["user_id"]), with_for_update=True)
    if user is None or not user.is_staff:
        raise UnauthorizedError("This user no longer exists", error_code="USER_NOT_FOUND")
    # Two first tickets may be open. Once one is used, only the saved secret counts.
    secret = user.totp_secret
    is_new = secret is None
    if is_new and "secret" in saved:
        secret = decrypt(saved["secret"], _TICKET_SECRET)
    step = matching_step(secret, code, user.totp_last_step) if secret else None
    if step is None:
        raise UnauthorizedError("The code is wrong or was used already", error_code="CODE_INVALID")
    await redis.delete(key)
    if is_new:
        user.totp_secret = secret
        session.add(AuditEvent(action=AuditAction.TWO_STEP_SET_UP, user_id=user.id))
    user.totp_last_step = step
    session.add(AuditEvent(action=AuditAction.STAFF_LOGGED_IN, user_id=user.id))
    return user
