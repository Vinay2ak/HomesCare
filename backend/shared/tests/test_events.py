from collections.abc import AsyncIterator
from typing import Any
from uuid import uuid4

import pytest
from fakeredis import FakeAsyncRedis
from redis.asyncio import Redis

from homecare_shared.events import (
    ESCROW_STREAM,
    QUOTE_EVENT_ADAPTER,
    QUOTE_STREAM,
    EscrowDisputedEvent,
    EscrowEvent,
    EscrowFundedEvent,
    EscrowRefundedEvent,
    EscrowReleasedEvent,
    EventConsumer,
    QuoteCheckEvent,
    publish_event,
)

COMMON: dict[str, Any] = {
    "escrow_id": uuid4(), "job_id": uuid4(), "homeowner_id": uuid4(), "technician_id": uuid4(),
    "amount_minor": 150_000, "currency": "INR",
}
EVENTS: list[EscrowEvent] = [
    EscrowFundedEvent(**COMMON, payment_reference="pay_1"),
    EscrowReleasedEvent(**COMMON, payout_reference="out_1"),
    EscrowDisputedEvent(**COMMON, raised_by=uuid4(), reason="Leak persists"),
    EscrowRefundedEvent(**COMMON, refund_reference="ref_1", reason="Dispute upheld"),
]


@pytest.fixture
async def redis() -> AsyncIterator[Redis]:
    client = FakeAsyncRedis(decode_responses=True)
    yield client
    await client.aclose()


async def make_consumer(redis: Redis, handler: Any, **options: Any) -> EventConsumer:
    consumer = EventConsumer(
        redis, group="core", consumer="c1", handler=handler, block_ms=10, retry_after_ms=0,
        **options,
    )
    await consumer.ensure_group()
    await consumer.ensure_group()  # Idempotent.
    return consumer


async def pending(redis: Redis) -> int:
    return (await redis.xpending(ESCROW_STREAM, "core"))["pending"]


async def test_round_trip_and_ack(redis: Redis) -> None:
    received: list[EscrowEvent] = []

    async def handler(event: EscrowEvent) -> None:
        received.append(event)

    for event in EVENTS:
        await publish_event(redis, event)
    consumer = await make_consumer(redis, handler)

    assert await consumer.run_once() == 4
    assert received == EVENTS
    assert await pending(redis) == 0


async def test_failed_event_is_retried(redis: Redis) -> None:
    attempts = 0

    async def handler(_: EscrowEvent) -> None:
        nonlocal attempts
        attempts += 1
        if attempts == 1:
            raise RuntimeError("temporary")

    await publish_event(redis, EVENTS[0])
    consumer = await make_consumer(redis, handler)
    await consumer.run_once()
    assert await pending(redis) == 1
    await consumer.run_once()
    assert attempts == 2
    assert await pending(redis) == 0


async def test_dead_letter_after_max_deliveries(redis: Redis) -> None:
    attempts = 0

    async def handler(_: EscrowEvent) -> None:
        nonlocal attempts
        attempts += 1
        raise RuntimeError("permanent")

    await publish_event(redis, EVENTS[0])
    consumer = await make_consumer(redis, handler, max_deliveries=2)
    for _ in range(4):
        await consumer.run_once()

    assert attempts == 2
    assert await pending(redis) == 0
    [(_, fields)] = await redis.xrange(consumer.dead_letter_stream)
    assert fields["reason"] == "max deliveries exceeded"


async def test_unparseable_event_is_dead_lettered(redis: Redis) -> None:
    async def handler(_: EscrowEvent) -> None:
        raise AssertionError("must not be called")

    await redis.xadd(ESCROW_STREAM, {"data": "{}"})
    consumer = await make_consumer(redis, handler)
    await consumer.run_once()
    assert await pending(redis) == 0
    assert await redis.xlen(consumer.dead_letter_stream) == 1


async def test_quote_events_have_their_own_stream(redis: Redis) -> None:
    received: list[QuoteCheckEvent] = []

    async def handler(event: QuoteCheckEvent) -> None:
        received.append(event)

    event = QuoteCheckEvent(event_type="quote.verdict_ready", quote_check_id=uuid4())
    await publish_event(redis, event, QUOTE_STREAM)
    consumer = await make_consumer(
        redis, handler, stream=QUOTE_STREAM, adapter=QUOTE_EVENT_ADAPTER
    )
    assert await consumer.run_once() == 1
    assert received == [event]
