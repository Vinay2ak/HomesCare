from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI

from app.config import get_settings
from app.routers import (
    auth,
    homes,
    internal,
    jobs,
    metrics,
    payments,
    prices,
    privacy,
    quotes,
    reviews,
    warranties,
    workers,
)
from app.services.otp import create_otp_sender
from app.services.payment_links import create_payment_links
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
    app.state.otp_sender = create_otp_sender()
    app.state.escrow_client = httpx.AsyncClient(base_url=settings.escrow_service_url, timeout=5)
    app.state.payment_links = create_payment_links(settings)
    try:
        yield
    finally:
        if app.state.payment_links:
            await app.state.payment_links.aclose()
        await app.state.escrow_client.aclose()
        await app.state.redis.aclose()
        await app.state.engine.dispose()


app = FastAPI(
    title="HomeCare Core API",
    version="0.1.0",
    lifespan=lifespan,
    responses=ERROR_RESPONSES,
)
app.add_middleware(RequestLoggingMiddleware)
register_exception_handlers(app)
app.include_router(create_health_router(settings.service_name, settings.db_schema))
for module in (
    auth, privacy, homes, jobs, quotes, payments, reviews, prices, metrics, warranties, workers,
    internal,
):
    app.include_router(module.router)
