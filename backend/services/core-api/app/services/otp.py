"""One-time passwords for phone login. Only a keyed hash is stored, in Redis."""

import hashlib
import hmac
import secrets
from typing import Protocol

from redis.asyncio import Redis

from homecare_shared.auth import get_auth_settings
from homecare_shared.crypto import phone_hash
from homecare_shared.exceptions import AppError, UnauthorizedError

OTP_SECONDS = 300
MAX_ATTEMPTS = 5
MAX_REQUESTS_PER_HOUR = 5
# Generous, because a mobile network can put many families behind one address.
MAX_REQUESTS_PER_HOUR_AND_IP = 60
MAX_REQUESTS_PER_HOUR_IN_DEVELOPMENT = 200


class OtpSender(Protocol):
    async def send(self, phone: str, otp: str) -> str | None:
        """Deliver the code. Only the development sender returns it."""
        ...


class DevelopmentOtpSender:
    """Sends nothing; the API response carries the code instead."""

    async def send(self, phone: str, otp: str) -> str | None:
        return otp


class UnconfiguredOtpSender:
    async def send(self, phone: str, otp: str) -> str | None:
        raise AppError(
            "Login codes cannot be sent: no SMS provider is configured",
            status_code=503,
            error_code="OTP_DELIVERY_NOT_CONFIGURED",
        )


def create_otp_sender() -> OtpSender:
    """Return a real SMS or WhatsApp sender here once there is one."""
    if get_auth_settings().environment in ("development", "test"):
        return DevelopmentOtpSender()
    return UnconfiguredOtpSender()


def otp_key(phone: str) -> str:
    return f"core:otp:{phone_hash(phone)}"


def _digest(phone: str, otp: str) -> str:
    key = get_auth_settings().jwt_secret.get_secret_value().encode()
    return hmac.new(key, f"otp:{phone}:{otp}".encode(), hashlib.sha256).hexdigest()


async def _count(redis: Redis, key: str, limit: int, message: str) -> None:
    async with redis.pipeline(transaction=True) as pipe:
        pipe.incr(key)
        pipe.expire(key, 3600, nx=True)
        pipe.ttl(key)
        count, _, ttl = await pipe.execute()
    if count > limit:
        raise AppError(
            message,
            status_code=429,
            error_code="OTP_LIMIT_REACHED",
            headers={"Retry-After": str(ttl)},
        )


async def request_otp(redis: Redis, sender: OtpSender, phone: str, ip: str | None = None) -> str | None:
    in_development = get_auth_settings().environment == "development"
    if ip:
        await _count(
            redis,
            f"core:otp-quota-ip:{ip}",
            MAX_REQUESTS_PER_HOUR_IN_DEVELOPMENT if in_development else MAX_REQUESTS_PER_HOUR_AND_IP,
            "Too many login codes requested from this network",
        )
    await _count(
        redis,
        f"core:otp-quota:{phone_hash(phone)}",
        MAX_REQUESTS_PER_HOUR_IN_DEVELOPMENT if in_development else MAX_REQUESTS_PER_HOUR,
        "Too many login codes requested for this number",
    )

    otp = f"{secrets.randbelow(1_000_000):06d}"
    key = otp_key(phone)
    async with redis.pipeline(transaction=True) as pipe:
        pipe.delete(key)
        pipe.hset(key, mapping={"digest": _digest(phone, otp), "attempts": 0})
        pipe.expire(key, OTP_SECONDS)
        await pipe.execute()
    return await sender.send(phone, otp)


async def verify_otp(redis: Redis, phone: str, otp: str) -> None:
    """Accept a code once, and allow a few guesses per code."""
    key = otp_key(phone)
    # Counted before comparing, so parallel guesses cannot exceed the limit.
    attempts = await redis.hincrby(key, "attempts", 1)
    digest = await redis.hget(key, "digest")
    if digest is None or attempts > MAX_ATTEMPTS:
        await redis.delete(key)
        raise _invalid()
    if not hmac.compare_digest(digest, _digest(phone, otp)):
        raise _invalid()
    if await redis.delete(key) != 1:
        raise _invalid()  # A parallel request used the code first.


def _invalid() -> UnauthorizedError:
    return UnauthorizedError("The code is wrong or has expired", error_code="OTP_INVALID")
