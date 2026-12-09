from fastapi import APIRouter
from sqlalchemy import func, select

from app.deps import AuthUser, Limit, Offset, Session
from app.models import AssetCategory, User, WorkerProfile
from app.schemas import Page, WorkerOut

router = APIRouter(tags=["workers"])


@router.get("/workers")
async def list_workers(
    user: AuthUser,
    session: Session,
    skill: AssetCategory | None = None,
    limit: Limit = 20,
    offset: Offset = 0,
) -> Page[WorkerOut]:
    """Verified workers to choose from when assigning a job, best rated first."""
    query = (
        select(
            User.id, User.full_name, WorkerProfile.skills, WorkerProfile.is_verified,
            WorkerProfile.rating_average, WorkerProfile.rating_count,
            WorkerProfile.completed_jobs_count,
        )
        .join(WorkerProfile, WorkerProfile.user_id == User.id)
        .where(User.role == "technician", WorkerProfile.is_verified)
    )
    if skill:
        query = query.where(WorkerProfile.skills.contains([skill.value]))
    total = await session.scalar(select(func.count()).select_from(query.subquery()))
    rows = await session.execute(
        query.order_by(WorkerProfile.rating_average.desc().nulls_last(), User.id)
        .limit(limit)
        .offset(offset)
    )
    return Page(
        items=[WorkerOut.model_validate(row) for row in rows],
        total=total or 0,
        limit=limit,
        offset=offset,
    )
