"""What happens when a job is finished and paid, whichever way it was booked."""

from datetime import datetime
from uuid import UUID

from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Asset, AssetHealth, Home, Job, JobStatus, WorkerProfile
from app.services.warranty import issue_warranty

HEALTH_POINTS = {
    AssetHealth.HEALTHY: 100,
    AssetHealth.SERVICE_DUE: 70,
    AssetHealth.NEEDS_REPAIR: 40,
}


async def complete_job(
    session: AsyncSession, job: Job, warranty_days: int, completed_at: datetime
) -> None:
    """The caller holds the job's row lock and has checked it is not already complete."""
    job.status = JobStatus.COMPLETED
    await issue_warranty(session, job, warranty_days, completed_at)
    if job.asset_id and (asset := await session.get(Asset, job.asset_id)):
        asset.last_serviced_at = completed_at
        asset.health_status = AssetHealth.HEALTHY
    if job.worker_id:
        await session.execute(
            insert(WorkerProfile)
            .values(user_id=job.worker_id, completed_jobs_count=1)
            .on_conflict_do_update(
                index_elements=[WorkerProfile.user_id],
                set_={"completed_jobs_count": WorkerProfile.completed_jobs_count + 1},
            )
        )
    await session.flush()
    await recalculate_health_score(session, job.home_id)


async def recalculate_health_score(session: AsyncSession, home_id: UUID) -> None:
    """The average over the home's assets. A home without assets keeps its score."""
    statuses = list(
        await session.scalars(select(Asset.health_status).where(Asset.home_id == home_id))
    )
    if statuses:
        score = round(sum(HEALTH_POINTS[status] for status in statuses) / len(statuses))
        await session.execute(
            update(Home).where(Home.id == home_id).values(home_health_score=score)
        )
