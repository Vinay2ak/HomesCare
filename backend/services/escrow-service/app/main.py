import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager, suppress

import httpx
from fastapi import FastAPI

from app.config import get_settings
from app.routers import disputes, escrow, internal
from app.services.outbox import run_relay
from homecare_shared.db import create_engine
from homecare_shared.events import create_redis
from homecare_shared.exceptions import ERROR_RESPONSES, register_exception_handlers
from homecare_shared.health import create_health_router
from homecare_shared.logging import RequestLoggingMiddleware, configure_logging

settings = get_settings()
configure_logging(settings.service_name, settings.log_level)


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    app.state.engine = create_engine(settings.database_url.get_secret_value(), settings.db_schema)
    app.state.redis = create_redis(settings.redis_url.get_secret_value())
    app.state.core_client = httpx.AsyncClient(base_url=settings.core_api_url, timeout=5)
    app.state.outbox_wake = asyncio.Event()
    relay = asyncio.create_task(run_relay(app))
    try:
        yield
    finally:
        relay.cancel()
        with suppress(asyncio.CancelledError):
            await relay
        await app.state.core_client.aclose()
        await app.state.redis.aclose()
        await app.state.engine.dispose()


app = FastAPI(
    title="HomeCare Escrow Service",
    version="0.1.0",
    lifespan=lifespan,
    responses=ERROR_RESPONSES,
)
app.add_middleware(RequestLoggingMiddleware)
register_exception_handlers(app)
app.include_router(create_health_router(settings.service_name, settings.db_schema))
for module in (escrow, disputes, internal):
    app.include_router(module.router)
