import logging
from typing import Literal
from uuid import UUID

from redis.asyncio import Redis
from redis.exceptions import RedisError

from homecare_shared.events import QUOTE_STREAM, QuoteCheckEvent, publish_event

logger = logging.getLogger(__name__)


async def announce(
    redis: Redis, quote_id: UUID, event_type: Literal["quote.sent", "quote.verdict_ready"]
) -> None:
    """Tell ai-media-service, which sends the messages. Call it after the commit.

    If Redis is down only the message is lost: the reviewers' queue and the
    family's page read the database.
    """
    event = QuoteCheckEvent(event_type=event_type, quote_check_id=quote_id)
    try:
        await publish_event(redis, event, QUOTE_STREAM)
    except RedisError:
        logger.exception("quote event not published", extra={"quote_check_id": str(quote_id)})
