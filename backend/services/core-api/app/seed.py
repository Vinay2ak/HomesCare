"""Create the development users and print their tokens: python -m app.seed"""

import asyncio

from sqlalchemy.dialects.postgresql import insert

from app.config import get_settings
from app.models import User
from homecare_shared import dev_tokens
from homecare_shared.db import create_engine


async def seed_users() -> None:
    settings = get_settings()
    engine = create_engine(settings.database_url.get_secret_value(), settings.db_schema)
    rows = [
        {"id": u.user_id, "phone": u.phone, "role": u.role, "full_name": f"Dev {u.role}"}
        for u in dev_tokens.DEV_USERS
    ]
    try:
        async with engine.begin() as connection:
            await connection.execute(insert(User).values(rows).on_conflict_do_nothing())
    finally:
        await engine.dispose()


if __name__ == "__main__":
    dev_tokens.require_development()
    asyncio.run(seed_users())
    dev_tokens.main()
