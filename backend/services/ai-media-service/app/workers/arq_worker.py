"""Background worker for notifications: python -m app.workers.arq_worker

It reads escrow events and enqueues one ARQ task per message to send. Tasks
look up names, phone numbers and links in core-api when they run, so none of
those pass through Redis.
"""

import asyncio
import logging
import os
import signal
import socket
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime
from functools import wraps
from typing import Any
from uuid import UUID

import httpx
from arq import ArqRedis, Retry, cron, func
from arq.connections import RedisSettings
from arq.worker import run_worker
from pydantic import BaseModel, TypeAdapter

from app.config import get_settings
from app.services.notifications import Contact, send_notification
from app.services.whatsapp import create_whatsapp_provider
from homecare_shared.auth import INTERNAL_KEY_HEADER
from homecare_shared.context import get_request_id, request_id_var
from homecare_shared.db import create_engine
from homecare_shared.events import (
    EscrowEvent,
    EscrowFundedEvent,
    EscrowReleasedEvent,
    EventConsumer,
    create_redis,
)
from homecare_shared.logging import REQUEST_ID_HEADER, configure_logging

GROUP = "ai-media-service-group"
MAX_TRIES = 10
EXPIRY_NOTICE_DAYS = 7
PAGE_SIZE = 500

logger = logging.getLogger(__name__)
Context = dict[str, Any]
Task = Callable[..., Awaitable[None]]


class WarrantyInfo(BaseModel):
    id: UUID
    certificate_code: str
    duration_days: int
    expires_at: datetime


class JobContext(BaseModel):
    job_id: UUID
    job_title: str
    job_status: str
    home_nickname: str
    worker_magic_token: str
    homeowner: Contact
    worker: Contact | None
    warranty: WarrantyInfo | None


class ExpiringWarranty(BaseModel):
    warranty_id: UUID
    certificate_code: str
    expires_at: datetime
    job_title: str
    home_nickname: str
    homeowner: Contact


_expiring_adapter = TypeAdapter(list[ExpiringWarranty])


def format_inr(paise: int) -> str:
    """Indian digit grouping: 12345678 paise is ₹1,23,456.78."""
    rupees, remainder = divmod(paise, 100)
    digits = str(rupees)
    head, tail = digits[:-3], digits[-3:]
    while head:
        tail = f"{head[-2:]},{tail}"
        head = head[:-2]
    return f"₹{tail}.{remainder:02d}"


async def _get(ctx: Context, path: str, **params: Any) -> httpx.Response:
    headers = {REQUEST_ID_HEADER: get_request_id() or ""}
    response = await ctx["core_client"].get(path, params=params, headers=headers)
    response.raise_for_status()
    return response


async def _get_job(ctx: Context, job_id: str) -> JobContext:
    response = await _get(ctx, f"/internal/jobs/{job_id}/notification-context")
    return JobContext.model_validate_json(response.content)


def retried(task: Task) -> Task:
    """ARQ retries a task only when asked to; ask after any failure, backing off."""

    @wraps(task)
    async def run(ctx: Context, request_id: str | None, *args: Any) -> None:
        token = request_id_var.set(request_id)
        try:
            await task(ctx, *args)
        except Retry:
            raise
        except Exception as exc:
            attempt = ctx["job_try"]
            logger.exception("notification task failed", extra={"attempt": attempt})
            raise Retry(defer=min(5 * 2**attempt, 900)) from exc
        finally:
            request_id_var.reset(token)

    return run


# --- Tasks -----------------------------------------------------------------


@retried
async def send_worker_proof_link(ctx: Context, event_id: str, job_id: str) -> None:
    job = await _get_job(ctx, job_id)
    if job.worker is None or job.job_status not in ("ASSIGNED", "IN_PROGRESS"):
        return  # The proof is already in, or the job has ended.
    base_url = get_settings().web_base_url.rstrip("/")
    await send_notification(
        ctx["engine"],
        ctx["whatsapp"],
        dedupe_key=f"{event_id}:worker_proof_link",
        recipient=job.worker,
        template_name="worker_proof_link",
        payload={
            "worker_name": job.worker.full_name,
            "job_title": job.job_title,
            "home": job.home_nickname,
            "proof_link": f"{base_url}/w/{job.worker_magic_token}",
        },
    )


@retried
async def send_warranty_certificate(ctx: Context, event_id: str, job_id: str) -> None:
    job = await _get_job(ctx, job_id)
    if job.warranty is None:
        # core-api's own event worker issues it, usually within a second.
        logger.info("warranty not issued yet", extra={"job_id": job_id})
        raise Retry(defer=min(2 ** ctx["job_try"], 900))
    await send_notification(
        ctx["engine"],
        ctx["whatsapp"],
        dedupe_key=f"{event_id}:warranty_certificate",
        recipient=job.homeowner,
        template_name="warranty_certificate",
        payload={
            "homeowner_name": job.homeowner.full_name,
            "job_title": job.job_title,
            "home": job.home_nickname,
            "certificate_code": job.warranty.certificate_code,
            "duration_days": job.warranty.duration_days,
            "expires_on": job.warranty.expires_at.date().isoformat(),
        },
    )


@retried
async def send_payout_receipt(
    ctx: Context, event_id: str, job_id: str, amount_paise: int, payout_reference: str
) -> None:
    job = await _get_job(ctx, job_id)
    if job.worker is None:
        return
    await send_notification(
        ctx["engine"],
        ctx["whatsapp"],
        dedupe_key=f"{event_id}:worker_payout_receipt",
        recipient=job.worker,
        template_name="worker_payout_receipt",
        payload={
            "worker_name": job.worker.full_name,
            "job_title": job.job_title,
            "amount_paise": amount_paise,
            "amount": format_inr(amount_paise),
            "payout_reference": payout_reference,
        },
    )


async def check_expiring_warranties(ctx: Context) -> None:
    """Runs daily. A reminder missed or failed today is still in the window tomorrow."""
    offset = sent = failed = 0
    while True:
        response = await _get(
            ctx,
            "/internal/warranties/expiring",
            within_days=EXPIRY_NOTICE_DAYS,
            limit=PAGE_SIZE,
            offset=offset,
        )
        warranties = _expiring_adapter.validate_json(response.content)
        for warranty in warranties:
            try:
                sent += await send_notification(
                    ctx["engine"],
                    ctx["whatsapp"],
                    dedupe_key=f"{warranty.warranty_id}:warranty_expiring",
                    recipient=warranty.homeowner,
                    template_name="warranty_expiring",
                    payload={
                        "homeowner_name": warranty.homeowner.full_name,
                        "job_title": warranty.job_title,
                        "home": warranty.home_nickname,
                        "certificate_code": warranty.certificate_code,
                        "expires_on": warranty.expires_at.date().isoformat(),
                    },
                )
            except Exception:
                failed += 1
                logger.exception(
                    "warranty reminder failed", extra={"warranty_id": str(warranty.warranty_id)}
                )
        if len(warranties) < PAGE_SIZE:
            break
        offset += PAGE_SIZE
    logger.info("expiring warranties checked", extra={"sent": sent, "failed": failed})


# --- Events to tasks -------------------------------------------------------


async def enqueue_for_event(queue: ArqRedis, event: EscrowEvent) -> None:
    async def enqueue(task: Task, *args: Any) -> None:
        # The fixed ID makes ARQ drop a second copy of the same task.
        await queue.enqueue_job(
            task.__name__,
            event.request_id,
            str(event.event_id),
            str(event.job_id),
            *args,
            _job_id=f"{event.event_id}:{task.__name__}",
        )

    if isinstance(event, EscrowFundedEvent):
        await enqueue(send_worker_proof_link)
    elif isinstance(event, EscrowReleasedEvent):
        await enqueue(send_warranty_certificate)
        await enqueue(send_payout_receipt, event.amount_minor, event.payout_reference)


def _stop_if_consumer_dies(task: asyncio.Task[None]) -> None:
    if not task.cancelled():
        logger.critical("event consumer stopped, restarting", exc_info=task.exception())
        os.kill(os.getpid(), signal.SIGTERM)


async def startup(ctx: Context) -> None:
    settings = get_settings()
    ctx["engine"] = create_engine(settings.database_url.get_secret_value(), settings.db_schema)
    ctx["whatsapp"] = create_whatsapp_provider()
    ctx["core_client"] = httpx.AsyncClient(
        base_url=settings.core_api_url,
        timeout=10,
        headers={INTERNAL_KEY_HEADER: settings.internal_service_key.get_secret_value()},
    )
    # ARQ's own connection returns bytes, so the stream has a separate one.
    ctx["stream_redis"] = create_redis(settings.redis_url.get_secret_value())

    async def handler(event: EscrowEvent) -> None:
        await enqueue_for_event(ctx["redis"], event)

    consumer = EventConsumer(
        ctx["stream_redis"], group=GROUP, consumer=socket.gethostname(), handler=handler
    )
    ctx["consumer"] = asyncio.create_task(consumer.run())
    ctx["consumer"].add_done_callback(_stop_if_consumer_dies)


async def shutdown(ctx: Context) -> None:
    ctx["consumer"].cancel()
    await asyncio.gather(ctx["consumer"], return_exceptions=True)
    await ctx["stream_redis"].aclose()
    await ctx["core_client"].aclose()
    await ctx["engine"].dispose()


class WorkerSettings:
    functions = [
        func(task, max_tries=MAX_TRIES)
        for task in (send_worker_proof_link, send_warranty_certificate, send_payout_receipt)
    ]
    # 03:30 UTC is 09:00 in India.
    cron_jobs = [cron(check_expiring_warranties, hour=3, minute=30)]
    timezone = UTC
    redis_settings = RedisSettings.from_dsn(get_settings().redis_url.get_secret_value())
    queue_name = "homecare:notifications"
    on_startup = startup
    on_shutdown = shutdown
    job_timeout = 120
    health_check_interval = 30


if __name__ == "__main__":
    configure_logging("ai-arq-worker", get_settings().log_level)
    run_worker(WorkerSettings)  # type: ignore[arg-type]
