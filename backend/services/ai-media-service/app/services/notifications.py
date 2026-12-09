from typing import Any
from uuid import UUID

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.models import NotificationLog, NotificationStatus
from app.services.whatsapp import WhatsAppProvider


class Contact(BaseModel):
    id: UUID
    phone: str
    full_name: str | None


async def send_notification(
    engine: AsyncEngine,
    provider: WhatsAppProvider,
    *,
    dedupe_key: str,
    recipient: Contact,
    template_name: str,
    payload: dict[str, Any],
) -> bool:
    """Send once per `dedupe_key`. Returns False if it had already been sent.

    A failure is recorded and raised; calling again retries it.
    """
    async with AsyncSession(engine) as session:
        await session.execute(
            insert(NotificationLog)
            .values(
                dedupe_key=dedupe_key,
                recipient_id=recipient.id,
                recipient_phone=recipient.phone,
                channel=provider.channel,
                template_name=template_name,
                payload_json=payload,
            )
            .on_conflict_do_nothing(index_elements=[NotificationLog.dedupe_key])
        )
        await session.commit()

        # Locked while sending, so a duplicate task waits and then sees SENT.
        log = (
            await session.scalars(
                select(NotificationLog)
                .where(NotificationLog.dedupe_key == dedupe_key)
                .with_for_update()
            )
        ).one()
        if log.status is NotificationStatus.SENT:
            return False
        try:
            log.provider_message_id = await provider.send_template(
                log.recipient_phone, log.template_name, log.payload_json
            )
        except Exception:
            log.status = NotificationStatus.FAILED
            await session.commit()
            raise
        log.status = NotificationStatus.SENT
        await session.commit()
        return True
