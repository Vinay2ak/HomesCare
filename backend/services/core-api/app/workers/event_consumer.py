"""Applies escrow events to jobs: python -m app.workers.event_consumer

Escrow-service decides what happened to the money; this keeps jobs in step.
Redelivered and late events are harmless, because each one is applied under the
job's row lock and COMPLETED and CANCELLED are final.
"""

import asyncio
import logging
import socket

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession
from sqlalchemy.orm import selectinload

from app.config import get_settings
from app.models import Job, JobStatus
from app.services.completion import complete_job
from homecare_shared.db import create_engine
from homecare_shared.events import (
    EscrowDisputedEvent,
    EscrowEvent,
    EscrowRefundedEvent,
    EscrowReleasedEvent,
    EventConsumer,
    create_redis,
)
from homecare_shared.logging import configure_logging

GROUP = "core-api-group"
PLATFORM_WARRANTY_DAYS = 60
# Retries are a minute apart, so this rides out an hour without the database.
MAX_DELIVERIES = 60
FINAL_STATUSES = (JobStatus.COMPLETED, JobStatus.CANCELLED)

logger = logging.getLogger(__name__)


async def handle_event(engine: AsyncEngine, event: EscrowEvent) -> None:
    if not isinstance(event, EscrowReleasedEvent | EscrowDisputedEvent | EscrowRefundedEvent):
        return
    async with AsyncSession(engine) as session, session.begin():
        job = await session.scalar(
            select(Job)
            .where(Job.id == event.job_id)
            .options(selectinload(Job.proof))
            .with_for_update()
        )
        context = {"event_type": event.event_type, "job_id": str(event.job_id)}
        if job is None:
            logger.error("escrow event for an unknown job", extra=context)
            return
        if job.status in FINAL_STATUSES:
            logger.info("escrow event ignored, job is final", extra=context)
            return

        if isinstance(event, EscrowReleasedEvent):
            # Paying the worker directly from escrow also accepts the proof.
            if job.proof and job.proof.approved_at is None:
                job.proof.approved_at = event.occurred_at
            await complete_job(session, job, PLATFORM_WARRANTY_DAYS, event.occurred_at)
        elif isinstance(event, EscrowDisputedEvent):
            job.status = JobStatus.DISPUTED
        else:
            job.status = JobStatus.CANCELLED
        logger.info("escrow event applied", extra={**context, "job_status": job.status})


async def main() -> None:
    settings = get_settings()
    engine = create_engine(settings.database_url.get_secret_value(), settings.db_schema)
    redis = create_redis(settings.redis_url.get_secret_value())

    async def handler(event: EscrowEvent) -> None:
        await handle_event(engine, event)

    logger.info("event worker started", extra={"group": GROUP})
    try:
        await EventConsumer(
            redis,
            group=GROUP,
            consumer=socket.gethostname(),
            handler=handler,
            max_deliveries=MAX_DELIVERIES,
        ).run()
    finally:
        await redis.aclose()
        await engine.dispose()


if __name__ == "__main__":
    configure_logging("core-event-worker", get_settings().log_level)
    asyncio.run(main())
