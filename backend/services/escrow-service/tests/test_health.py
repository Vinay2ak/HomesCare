import pytest
from fastapi.testclient import TestClient
from sqlalchemy.ext.asyncio import AsyncEngine

from homecare_shared import health
from homecare_shared.db import create_engine
from homecare_shared.events import create_redis


def test_health_is_503_when_dependencies_are_down(client: TestClient) -> None:
    unreachable = "postgresql+asyncpg://nobody:nothing@127.0.0.1:1/none"
    client.app.state.engine = create_engine(unreachable, "escrow")  # type: ignore[attr-defined]
    client.app.state.redis = create_redis("redis://127.0.0.1:1/0")  # type: ignore[attr-defined]
    response = client.get("/health")
    assert response.status_code == 503
    assert response.json() == {
        "status": "degraded",
        "service": "escrow-service",
        "checks": {"database": "error", "redis": "error"},
    }


def test_health_is_200_when_dependencies_answer(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def database_ok(engine: AsyncEngine, schema: str) -> None:
        assert schema == "escrow"

    async def redis_ok(_: object) -> None: ...

    monkeypatch.setattr(health, "_check_database", database_ok)
    monkeypatch.setattr(health, "_check_redis", redis_ok)
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json()["status"] == "ok"
