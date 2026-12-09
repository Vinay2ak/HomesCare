from datetime import datetime, timedelta

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Job, Warranty
from app.tokens import new_certificate_code


async def issue_warranty(
    session: AsyncSession, job: Job, duration_days: int, starts_at: datetime
) -> None:
    code = new_certificate_code()
    while await session.scalar(select(Warranty.id).where(Warranty.certificate_code == code)):
        code = new_certificate_code()
    session.add(
        Warranty(
            job_id=job.id,
            home_id=job.home_id,
            asset_id=job.asset_id,
            worker_id=job.worker_id,
            duration_days=duration_days,
            starts_at=starts_at,
            expires_at=starts_at + timedelta(days=duration_days),
            certificate_code=code,
        )
    )
