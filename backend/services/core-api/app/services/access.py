"""Ownership-scoped lookups.

Records that belong to someone else are reported as missing (404, not 403), so
IDs cannot be probed.
"""

from uuid import UUID

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models import Asset, Home, Job, Room, Warranty
from homecare_shared.auth import CurrentUser
from homecare_shared.exceptions import NotFoundError


async def get_owned_home(session: AsyncSession, home_id: UUID, user: CurrentUser) -> Home:
    home = await session.scalar(
        select(Home).where(Home.id == home_id, Home.owner_id == user.user_id)
    )
    if home is None:
        raise NotFoundError("Home not found")
    return home


async def require_room_in_home(session: AsyncSession, room_id: UUID, home_id: UUID) -> None:
    if not await session.scalar(select(Room.id).where(Room.id == room_id, Room.home_id == home_id)):
        raise NotFoundError("Room not found in this home")


async def require_asset_in_home(session: AsyncSession, asset_id: UUID, home_id: UUID) -> None:
    found = await session.scalar(
        select(Asset.id).where(Asset.id == asset_id, Asset.home_id == home_id)
    )
    if not found:
        raise NotFoundError("Asset not found in this home")


async def get_visible_job(session: AsyncSession, job_id: UUID, user: CurrentUser) -> Job:
    """For the home's owner or the assigned worker, with proof and warranty loaded."""
    job = await session.scalar(
        select(Job)
        .join(Home, Home.id == Job.home_id)
        .where(Job.id == job_id, or_(Home.owner_id == user.user_id, Job.worker_id == user.user_id))
        .options(selectinload(Job.proof), selectinload(Job.warranty))
        .execution_options(populate_existing=True)
    )
    if job is None:
        raise NotFoundError("Job not found")
    return job


async def lock_owned_job(session: AsyncSession, job_id: UUID, user: CurrentUser) -> Job:
    """Row-locked, so concurrent status changes are serialised."""
    job = await session.scalar(
        select(Job)
        .join(Home, Home.id == Job.home_id)
        .where(Job.id == job_id, Home.owner_id == user.user_id)
        .options(selectinload(Job.proof))
        .with_for_update(of=Job)
    )
    if job is None:
        raise NotFoundError("Job not found")
    return job


async def lock_owned_warranty(
    session: AsyncSession, warranty_id: UUID, user: CurrentUser
) -> Warranty:
    warranty = await session.scalar(
        select(Warranty)
        .join(Home, Home.id == Warranty.home_id)
        .where(Warranty.id == warranty_id, Home.owner_id == user.user_id)
        .with_for_update(of=Warranty)
    )
    if warranty is None:
        raise NotFoundError("Warranty not found")
    return warranty
