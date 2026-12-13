"""Give someone a staff account, or a new start with their authenticator app.

    python -m app.add_staff reviewer +919876543210 "Full Name"
    python -m app.add_staff admin +919876543210 "Full Name"
    python -m app.add_staff reset +919876543210

The role is reviewer (judges quotes) or admin (also keeps the price book). Nobody
can sign up as either. They log in with a code by SMS, and then with a code from an
authenticator app, which they set up at their first login. Use reset when they lost
the phone with that app: the next login sets it up again. Check who is asking first.
"""

import asyncio
import re
import sys

from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncConnection

from app.config import get_settings
from app.models import STAFF_ROLES, AuditAction, AuditEvent, User
from homecare_shared.crypto import phone_hash
from homecare_shared.db import create_engine


async def add_staff(connection: AsyncConnection, role: str, phone: str, full_name: str) -> str:
    await connection.execute(
        insert(User)
        .values(phone=phone, role=role, full_name=full_name)
        .on_conflict_do_nothing(index_elements=[User.phone_hash])
    )
    actual = await connection.scalar(select(User.role).where(User.phone_hash == phone_hash(phone)))
    if actual != role:
        sys.exit(f"{phone} already has an account as {actual}. Use another number.")
    return f"{full_name} can now log in with {phone} as {role}."


async def reset_two_step(connection: AsyncConnection, phone: str) -> str:
    """Open sessions end too, at the latest after 15 minutes."""
    user_id = await connection.scalar(
        update(User)
        .where(User.phone_hash == phone_hash(phone), User.role.in_(STAFF_ROLES))
        .values(totp_secret=None, totp_last_step=None)
        .returning(User.id)
    )
    if user_id is None:
        sys.exit(f"{phone} has no staff account.")
    await connection.execute(
        insert(AuditEvent).values(action=AuditAction.TWO_STEP_RESET, user_id=user_id)
    )
    return f"{phone} sets up an authenticator app at the next login."


async def main(command: str, phone: str, *names: str) -> None:
    settings = get_settings()
    engine = create_engine(settings.database_url.get_secret_value(), settings.db_schema)
    try:
        async with engine.begin() as connection:
            if command == "reset":
                print(await reset_two_step(connection, phone))
            else:
                print(await add_staff(connection, command, phone, *names))
    finally:
        await engine.dispose()


if __name__ == "__main__":
    command, *rest = sys.argv[1:] or [""]
    if (
        command not in (*STAFF_ROLES, "reset")
        or len(rest) != (1 if command == "reset" else 2)
        or not re.fullmatch(r"\+[1-9][0-9]{9,14}", rest[0])
    ):
        sys.exit(__doc__)
    asyncio.run(main(command, *rest))
