"""WhatsApp provider interface.

To go live, implement WhatsAppProvider against the Meta WhatsApp Cloud API
(POST /{phone-number-id}/messages with a template message), add its channel to
NotificationChannel, and return it from create_whatsapp_provider. The template
names and variables used here must be registered with Meta first.
"""

import logging
from typing import Any, Protocol
from uuid import uuid4

from app.models import NotificationChannel

logger = logging.getLogger(__name__)


class WhatsAppProvider(Protocol):
    channel: NotificationChannel

    async def send_template(self, to_phone: str, template_name: str, payload: dict[str, Any]) -> str:
        """Return the provider's message ID, or raise if it was not accepted."""
        ...


class SimulatedWhatsAppProvider:
    """Sends nothing. The message can be read at GET /notifications."""

    channel = NotificationChannel.WHATSAPP_SIMULATED

    async def send_template(self, to_phone: str, template_name: str, payload: dict[str, Any]) -> str:
        message_id = f"sim_wa_{uuid4().hex}"
        # The payload is left out: it can hold a worker's secret link.
        logger.info(
            "whatsapp message simulated",
            extra={
                "template": template_name,
                "to_phone_suffix": to_phone[-4:],
                "message_id": message_id,
            },
        )
        return message_id


def create_whatsapp_provider() -> WhatsAppProvider:
    return SimulatedWhatsAppProvider()
