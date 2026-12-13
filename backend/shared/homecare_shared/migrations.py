"""Alembic runner. Apart from db.py, so that running services never load Alembic."""

import asyncio

from alembic import context
from sqlalchemy import Connection, MetaData

from homecare_shared.db import create_engine


def run_migrations(metadata: MetaData, database_url: str, schema: str) -> None:
    """Entry point for each service's migrations/env.py."""
    if context.is_offline_mode():
        context.configure(url=database_url, target_metadata=metadata, literal_binds=True)
        with context.begin_transaction():
            context.run_migrations()
        return
    asyncio.run(_run_online(metadata, database_url, schema))


async def _run_online(metadata: MetaData, database_url: str, schema: str) -> None:
    def migrate(connection: Connection) -> None:
        context.configure(connection=connection, target_metadata=metadata, compare_type=True)
        with context.begin_transaction():
            context.run_migrations()

    engine = create_engine(database_url, schema)
    try:
        async with engine.connect() as connection:
            await connection.run_sync(migrate)
    finally:
        await engine.dispose()
