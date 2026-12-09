"""GET /health: 200 when Postgres and Redis both answer, 503 otherwise."""

import asyncio
import logging
from collections.abc import Awaitable
from typing import Literal

from fastapi import APIRouter, Request, Response
from pydantic import BaseModel
from redis.asyncio import Redis
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

CHECK_TIMEOUT_SECONDS = 2.0

logger = logging.getLogger(__name__)

CheckStatus = Literal["ok", "error"]


class HealthResponse(BaseModel):
    status: Literal["ok", "degraded"]
    service: str
    checks: dict[str, CheckStatus]


async def _check_database(engine: AsyncEngine, schema: str) -> None:
    async with engine.connect() as connection:
        # current_schema() is NULL when the schema is missing or not accessible.
        current = await connection.scalar(text("SELECT current_schema()"))
    if current != schema:
        raise RuntimeError(f"expected schema {schema!r}, connected to {current!r}")


async def _check_redis(redis: Redis) -> None:
    await redis.ping()


async def _run_check(name: str, check: Awaitable[None]) -> CheckStatus:
    try:
        async with asyncio.timeout(CHECK_TIMEOUT_SECONDS):
            await check
    except Exception as exc:
        logger.warning("health check failed", extra={"check": name, "error": repr(exc)})
        return "error"
    return "ok"


def create_health_router(service: str, schema: str) -> APIRouter:
    """Expects `app.state.engine` and `app.state.redis`, set by the service lifespan."""
    router = APIRouter(tags=["health"])

    @router.get("/health", responses={503: {"model": HealthResponse}})
    async def health(request: Request, response: Response) -> HealthResponse:
        state = request.app.state
        database, redis = await asyncio.gather(
            _run_check("database", _check_database(state.engine, schema)),
            _run_check("redis", _check_redis(state.redis)),
        )
        healthy = database == redis == "ok"
        response.status_code = 200 if healthy else 503
        return HealthResponse(
            status="ok" if healthy else "degraded",
            service=service,
            checks={"database": database, "redis": redis},
        )

    return router
