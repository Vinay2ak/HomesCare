"""Escrow and quote events carried on Redis Streams.

Delivery is at least once: a message is acknowledged only after its handler
succeeds, so handlers must be idempotent (deduplicate on `event_id`).
"""

import asyncio
import logging
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime
from typing import Annotated, Any, Literal
from uuid import UUID, uuid4

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, TypeAdapter, ValidationError
from redis.asyncio import Redis
from redis.exceptions import RedisError, ResponseError

from homecare_shared.context import get_request_id, request_id_var

ESCROW_STREAM = "escrow.events"
QUOTE_STREAM = "quote.events"
STREAM_MAX_LENGTH = 100_000
# Must stay above EventConsumer.block_ms, or idle blocking reads would time out.
REDIS_SOCKET_TIMEOUT_SECONDS = 10

logger = logging.getLogger(__name__)


class EscrowEventBase(BaseModel):
    model_config = ConfigDict(frozen=True)

    event_id: UUID = Field(default_factory=uuid4)
    occurred_at: AwareDatetime = Field(default_factory=lambda: datetime.now(UTC))
    request_id: str | None = Field(default_factory=get_request_id)
    escrow_id: UUID
    job_id: UUID
    homeowner_id: UUID
    technician_id: UUID
    amount_minor: int = Field(gt=0, description="Paise moved or held: the worker payout on release, otherwise the gross")
    currency: str = Field(pattern=r"^[A-Z]{3}$", description="ISO 4217 code")


class EscrowFundedEvent(EscrowEventBase):
    event_type: Literal["escrow.funded"] = "escrow.funded"
    payment_reference: str


class EscrowReleasedEvent(EscrowEventBase):
    event_type: Literal["escrow.released"] = "escrow.released"
    payout_reference: str


class EscrowDisputedEvent(EscrowEventBase):
    event_type: Literal["escrow.disputed"] = "escrow.disputed"
    raised_by: UUID
    reason: str


class EscrowRefundedEvent(EscrowEventBase):
    event_type: Literal["escrow.refunded"] = "escrow.refunded"
    refund_reference: str
    reason: str


EscrowEvent = Annotated[
    EscrowFundedEvent | EscrowReleasedEvent | EscrowDisputedEvent | EscrowRefundedEvent,
    Field(discriminator="event_type"),
]
ESCROW_EVENT_ADAPTER: TypeAdapter[EscrowEvent] = TypeAdapter(EscrowEvent)


class QuoteCheckEvent(BaseModel):
    """Carries no names or links: whoever handles it asks core-api for them."""

    model_config = ConfigDict(frozen=True)

    event_id: UUID = Field(default_factory=uuid4)
    occurred_at: AwareDatetime = Field(default_factory=lambda: datetime.now(UTC))
    request_id: str | None = Field(default_factory=get_request_id)
    event_type: Literal["quote.sent", "quote.verdict_ready"]
    quote_check_id: UUID


QUOTE_EVENT_ADAPTER: TypeAdapter[QuoteCheckEvent] = TypeAdapter(QuoteCheckEvent)
EventHandler = Callable[[Any], Awaitable[None]]


def create_redis(url: str) -> Redis:
    return Redis.from_url(
        url,
        decode_responses=True,
        socket_connect_timeout=2,
        socket_timeout=REDIS_SOCKET_TIMEOUT_SECONDS,
    )


async def publish_event(
    redis: Redis, event: EscrowEvent | QuoteCheckEvent, stream: str = ESCROW_STREAM
) -> str:
    """Append an event to the stream and return its stream message ID."""
    return await redis.xadd(
        stream,
        {"event_type": event.event_type, "data": event.model_dump_json()},
        maxlen=STREAM_MAX_LENGTH,
        approximate=True,
    )


class EventConsumer:
    """Consumer-group reader with retries and a dead-letter stream.

    Use one `group` per service and a unique `consumer` name per process. A
    failed message is retried once it has been idle for `retry_after_ms`, which
    must exceed the longest handler run time. After `max_deliveries` attempts,
    or at once if it cannot be parsed, it moves to `<stream>:dead:<group>`.
    """

    def __init__(
        self,
        redis: Redis,
        *,
        group: str,
        consumer: str,
        handler: EventHandler,
        stream: str = ESCROW_STREAM,
        adapter: TypeAdapter[Any] = ESCROW_EVENT_ADAPTER,
        batch_size: int = 10,
        block_ms: int = 5_000,
        retry_after_ms: int = 60_000,
        max_deliveries: int = 5,
    ) -> None:
        self._redis = redis
        self._group = group
        self._consumer = consumer
        self._handler = handler
        self._stream = stream
        self._adapter = adapter
        self._batch_size = batch_size
        self._block_ms = block_ms
        self._retry_after_ms = retry_after_ms
        self._max_deliveries = max_deliveries
        self.dead_letter_stream = f"{stream}:dead:{group}"

    async def ensure_group(self) -> None:
        try:
            await self._redis.xgroup_create(self._stream, self._group, id="0", mkstream=True)
        except ResponseError as exc:
            if "BUSYGROUP" not in str(exc):
                raise

    async def run(self) -> None:
        """Consume until the surrounding task is cancelled."""
        while True:
            try:
                await self.ensure_group()
                while True:
                    await self.run_once()
            except RedisError:
                logger.exception("event consumer lost redis", extra={"group": self._group})
                await asyncio.sleep(1)

    async def run_once(self) -> int:
        """Process one batch of retries and one of new messages; return the count."""
        claimed = await self._redis.xautoclaim(
            self._stream,
            self._group,
            self._consumer,
            min_idle_time=self._retry_after_ms,
            count=self._batch_size,
        )
        retries = claimed[1]
        for message_id, fields in retries:
            await self._process(message_id, fields, is_retry=True)

        response = await self._redis.xreadgroup(
            self._group,
            self._consumer,
            {self._stream: ">"},
            count=self._batch_size,
            # Do not wait for new messages while there is a backlog of retries.
            block=None if retries else self._block_ms,
        )
        new = response[0][1] if response else []
        for message_id, fields in new:
            await self._process(message_id, fields, is_retry=False)
        return len(retries) + len(new)

    async def _process(self, message_id: str, fields: dict[str, str], *, is_retry: bool) -> None:
        try:
            event = self._adapter.validate_json(fields.get("data", ""))
        except ValidationError as exc:
            await self._dead_letter(message_id, fields, f"invalid event: {exc.error_count()} errors")
            return

        if is_retry and await self._delivery_count(message_id) > self._max_deliveries:
            await self._dead_letter(message_id, fields, "max deliveries exceeded")
            return

        token = request_id_var.set(event.request_id)
        try:
            await self._handler(event)
        except Exception:
            logger.exception(
                "event handler failed",
                extra={"event_id": str(event.event_id), "event_type": event.event_type},
            )
            return  # Left unacknowledged, so it is retried.
        finally:
            request_id_var.reset(token)
        await self._redis.xack(self._stream, self._group, message_id)

    async def _delivery_count(self, message_id: str) -> int:
        pending = await self._redis.xpending_range(
            self._stream, self._group, min=message_id, max=message_id, count=1
        )
        return pending[0]["times_delivered"] if pending else 0

    async def _dead_letter(self, message_id: str, fields: dict[str, str], reason: str) -> None:
        logger.error("event dead-lettered", extra={"message_id": message_id, "reason": reason})
        async with self._redis.pipeline(transaction=True) as pipe:
            pipe.xadd(
                self.dead_letter_stream,
                {**fields, "source_message_id": message_id, "reason": reason},
                maxlen=STREAM_MAX_LENGTH,
                approximate=True,
            )
            pipe.xack(self._stream, self._group, message_id)
            await pipe.execute()
