"""Async SQLAlchemy engine and Alembic runner, both pinned to one schema.

Tables are declared without a schema name; search_path puts them, and each
service's alembic_version table, in the schema that service owns.
"""

import asyncio
from datetime import UTC, datetime
from enum import StrEnum

from alembic import context
from sqlalchemy import Connection, Enum, MetaData
from sqlalchemy.ext.asyncio import AsyncEngine, create_async_engine

NAMING_CONVENTION = {
    "ix": "ix_%(column_0_label)s",
    "uq": "uq_%(table_name)s_%(column_0_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}


def utcnow() -> datetime:
    return datetime.now(UTC)


def enum_type(enum: type[StrEnum], name: str) -> Enum:
    """VARCHAR plus a CHECK constraint: simpler to extend than a Postgres enum."""
    return Enum(
        enum,
        name=name,
        native_enum=False,
        create_constraint=True,
        length=32,
        values_callable=lambda members: [member.value for member in members],
    )


def create_engine(database_url: str, schema: str) -> AsyncEngine:
    return create_async_engine(
        database_url,
        pool_pre_ping=True,
        # Hosted Postgres (Neon) drops idle connections; replace them first.
        pool_recycle=240,
        # Keeps phone numbers, addresses and link tokens out of logged errors.
        hide_parameters=True,
        connect_args={"timeout": 5, "server_settings": {"search_path": schema}},
    )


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
