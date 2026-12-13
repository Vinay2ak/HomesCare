from typing import Annotated

from fastapi import APIRouter, Query

from app.deps import Admin, Session
from app.schemas import Metrics
from app.services.metrics import collect_metrics

router = APIRouter(tags=["metrics"])


@router.get("/metrics")
async def get_metrics(
    user: Admin, session: Session, days: Annotated[int, Query(ge=1, le=366)] = 30
) -> Metrics:
    """How Quote Check is doing. Only totals, nothing about a single family."""
    return await collect_metrics(session, days)
