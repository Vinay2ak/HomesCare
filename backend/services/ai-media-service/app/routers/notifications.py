from typing import Annotated

from fastapi import APIRouter, Query
from sqlalchemy import func, select, update

from app.deps import AuthUser, Session
from app.models import NotificationLog, NotificationStatus
from app.schemas import NotificationOut, NotificationPage
from homecare_shared.db import utcnow

router = APIRouter(tags=["notifications"])


@router.get("/notifications")
async def list_notifications(
    user: AuthUser,
    session: Session,
    status: NotificationStatus | None = None,
    template_name: Annotated[str | None, Query(pattern=r"^[a-z_]{1,80}$")] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0, le=1_000_000)] = 0,
) -> NotificationPage:
    """Newest first. Admins see every message, others only their own."""
    query = select(NotificationLog)
    if user.role != "admin":
        query = query.where(NotificationLog.recipient_id == user.user_id)
    if status:
        query = query.where(NotificationLog.status == status)
    if template_name:
        query = query.where(NotificationLog.template_name == template_name)
    total = await session.scalar(select(func.count()).select_from(query.subquery()))
    logs = await session.scalars(
        query.order_by(NotificationLog.created_at.desc(), NotificationLog.id)
        .limit(limit)
        .offset(offset)
    )
    unread = await session.scalar(
        select(func.count())
        .select_from(NotificationLog)
        .where(NotificationLog.recipient_id == user.user_id, NotificationLog.read_at.is_(None))
    )
    return NotificationPage(
        items=[NotificationOut.model_validate(log) for log in logs],
        unread=unread or 0,
        total=total or 0,
        limit=limit,
        offset=offset,
    )


@router.post("/notifications/read", status_code=204)
async def mark_notifications_read(user: AuthUser, session: Session) -> None:
    """Marks all of your own messages as seen."""
    await session.execute(
        update(NotificationLog)
        .where(NotificationLog.recipient_id == user.user_id, NotificationLog.read_at.is_(None))
        .values(read_at=utcnow())
    )
    await session.commit()
