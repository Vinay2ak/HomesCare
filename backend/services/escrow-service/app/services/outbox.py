"""Relays outbox rows to the Redis stream, at least once and in order."""

import asyncio
import logging

from fastapi import FastAPI
from redis.asyncio import Redis
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.models import OutboxEvent
from homecare_shared.db import utcnow
from homecare_shared.events import ESCROW_EVENT_ADAPTER, publish_event

BATCH_SIZE = 100
POLL_SECONDS = 5.0
# Arbitrary, but shared by every replica so that only one publishes at a time.
RELAY_LOCK_ID = 0x45534352

logger = logging.getLogger(__name__)


async def publish_pending(engine: AsyncEngine, redis: Redis) -> int:
    async with AsyncSession(engine) as session, session.begin():
        if not await session.scalar(select(func.pg_try_advisory_xact_lock(RELAY_LOCK_ID))):
            return 0
        rows = await session.scalars(
            select(OutboxEvent)
            .where(OutboxEvent.published_at.is_(None))
            .order_by(OutboxEvent.id)
            .limit(BATCH_SIZE)
        )
        events = list(rows)
        for event in events:
            await publish_event(redis, ESCROW_EVENT_ADAPTER.validate_python(event.payload))
            event.published_at = utcnow()
        return len(events)


async def run_relay(app: FastAPI) -> None:
    """Publish on `app.state.outbox_wake`, and poll for anything left behind."""
    wake: asyncio.Event = app.state.outbox_wake
    while True:
        wake.clear()
        published = 0
        try:
            published = await publish_pending(app.state.engine, app.state.redis)
        except Exception as exc:
            logger.warning("outbox relay failed, will retry", extra={"error": repr(exc)})
        if published == BATCH_SIZE:
            continue
        try:
            async with asyncio.timeout(POLL_SECONDS):
                await wake.wait()
        except TimeoutError:
            pass
