import asyncio
import os
import subprocess
import sys
from collections.abc import Iterator

import pytest
from fakeredis import FakeAsyncRedis
from fastapi.testclient import TestClient
from sqlalchemy import text

DATABASE_URL = os.environ["TEST_DATABASE_URL"]  # Run through `make test-escrow-service`.
os.environ.update(
    ENVIRONMENT="test",
    JWT_SECRET="test-jwt-secret-0123456789abcdef0123456789",
    INTERNAL_SERVICE_KEY="test-internal-key-0123456789abcdef01234",
    DATABASE_URL=DATABASE_URL,
    REDIS_URL="redis://127.0.0.1:1/0",
    CORE_API_URL="http://127.0.0.1:1",
)

from app.main import app  # noqa: E402
from homecare_shared.db import create_engine  # noqa: E402


@pytest.fixture(scope="session")
def database() -> None:
    """A fresh schema built by the real migrations."""

    async def reset() -> None:
        engine = create_engine(DATABASE_URL, "escrow")
        async with engine.begin() as connection:
            await connection.execute(text("DROP SCHEMA IF EXISTS escrow CASCADE"))
            await connection.execute(text("CREATE SCHEMA escrow"))
        await engine.dispose()

    asyncio.run(reset())
    for command in (["upgrade", "head"], ["check"], ["downgrade", "base"], ["upgrade", "head"]):
        subprocess.run([sys.executable, "-m", "alembic", *command], check=True)


@pytest.fixture
def client(database: None) -> Iterator[TestClient]:
    with TestClient(app) as test_client:
        app.state.redis = FakeAsyncRedis(decode_responses=True)
        yield test_client
