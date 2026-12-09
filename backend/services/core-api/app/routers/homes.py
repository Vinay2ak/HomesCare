from uuid import UUID

from fastapi import APIRouter
from sqlalchemy import String, cast, func, literal, null, select, union_all
from sqlalchemy.orm import selectinload

from app.deps import AuthUser, Limit, Offset, Resident, Session
from app.models import Asset, Home, Job, JobProof, JobStatus, Room, Warranty, WarrantyStatus
from app.schemas import (
    AssetCreate,
    AssetOut,
    AssetUpdate,
    HomeCreate,
    HomeDetail,
    HomeOut,
    HomeSummary,
    Page,
    PassportAsset,
    PassportOut,
    PassportRoom,
    PassportWarranty,
    RoomCreate,
    RoomOut,
    TimelineEntry,
    TimelineEventType,
    TokenPath,
)
from app.services.access import get_owned_home, require_room_in_home
from homecare_shared.db import utcnow
from homecare_shared.exceptions import NotFoundError

router = APIRouter(tags=["homes"])


@router.post("/homes", status_code=201, response_model=HomeOut)
async def create_home(body: HomeCreate, user: Resident, session: Session) -> Home:
    home = Home(owner_id=user.user_id, **body.model_dump())
    session.add(home)
    await session.commit()
    return home


@router.get("/homes", response_model=list[HomeOut])
async def list_homes(user: AuthUser, session: Session) -> list[Home]:
    homes = await session.scalars(
        select(Home).where(Home.owner_id == user.user_id).order_by(Home.created_at, Home.id)
    )
    return list(homes)


@router.get("/homes/{home_id}", response_model=HomeDetail)
async def get_home(home_id: UUID, user: AuthUser, session: Session) -> Home:
    home = await session.scalar(
        select(Home)
        .where(Home.id == home_id, Home.owner_id == user.user_id)
        .options(selectinload(Home.rooms), selectinload(Home.assets))
    )
    if home is None:
        raise NotFoundError("Home not found")
    return home


async def _count_verified_repairs(session: Session, home_id: UUID) -> int:
    count = await session.scalar(
        select(func.count())
        .select_from(JobProof)
        .join(Job, Job.id == JobProof.job_id)
        .where(Job.home_id == home_id, JobProof.approved_at.is_not(None))
    )
    return count or 0


@router.get("/homes/{home_id}/summary")
async def get_home_summary(home_id: UUID, user: AuthUser, session: Session) -> HomeSummary:
    home = await get_owned_home(session, home_id, user)
    warranties = await session.scalar(
        select(func.count())
        .select_from(Warranty)
        .where(
            Warranty.home_id == home_id,
            Warranty.status == WarrantyStatus.ACTIVE,
            Warranty.expires_at > utcnow(),
        )
    )
    spend = await session.scalar(
        select(func.sum(Job.final_amount_inr)).where(
            Job.home_id == home_id, Job.status.in_((JobStatus.APPROVED, JobStatus.COMPLETED))
        )
    )
    return HomeSummary(
        home_health_score=home.home_health_score,
        active_warranty_count=warranties or 0,
        verified_repair_count=await _count_verified_repairs(session, home_id),
        total_spend_inr=spend or 0,
    )


@router.get("/passport/{public_passport_slug}")
async def get_passport(public_passport_slug: TokenPath, session: Session) -> PassportOut:
    """Public: no login."""
    home = await session.scalar(
        select(Home)
        .where(Home.public_passport_slug == public_passport_slug)
        .options(selectinload(Home.rooms), selectinload(Home.assets))
    )
    if home is None:
        raise NotFoundError("Passport not found")

    repairs = await _count_verified_repairs(session, home.id)
    warranties = await session.execute(
        select(Warranty, Job.title, Job.category)
        .join(Job, Job.id == Warranty.job_id)
        .where(
            Warranty.home_id == home.id,
            Warranty.status == WarrantyStatus.ACTIVE,
            Warranty.expires_at > utcnow(),
        )
        .order_by(Warranty.expires_at)
    )
    room_names = {room.id: room.name for room in home.rooms}
    return PassportOut(
        nickname=home.nickname,
        city=home.city,
        home_health_score=home.home_health_score,
        rooms=[PassportRoom.model_validate(room) for room in home.rooms],
        assets=[
            PassportAsset(
                category=asset.category,
                room_name=room_names.get(asset.room_id) if asset.room_id else None,
                brand=asset.brand,
                model_number=asset.model_number,
                health_status=asset.health_status,
                warranty_expiry=asset.warranty_expiry,
                last_serviced_at=asset.last_serviced_at,
            )
            for asset in home.assets
        ],
        verified_repair_count=repairs,
        active_warranties=[
            PassportWarranty(
                certificate_code=warranty.certificate_code,
                job_title=title,
                category=category,
                duration_days=warranty.duration_days,
                starts_at=warranty.starts_at,
                expires_at=warranty.expires_at,
            )
            for warranty, title, category in warranties
        ],
    )


@router.post("/homes/{home_id}/rooms", status_code=201, response_model=RoomOut)
async def create_room(home_id: UUID, body: RoomCreate, user: AuthUser, session: Session) -> Room:
    await get_owned_home(session, home_id, user)
    room = Room(home_id=home_id, **body.model_dump())
    session.add(room)
    await session.commit()
    return room


@router.post("/homes/{home_id}/assets", status_code=201, response_model=AssetOut)
async def create_asset(home_id: UUID, body: AssetCreate, user: AuthUser, session: Session) -> Asset:
    await get_owned_home(session, home_id, user)
    if body.room_id:
        await require_room_in_home(session, body.room_id, home_id)
    asset = Asset(home_id=home_id, **body.model_dump())
    session.add(asset)
    await session.commit()
    return asset


@router.patch("/assets/{asset_id}", response_model=AssetOut)
async def update_asset(
    asset_id: UUID, body: AssetUpdate, user: AuthUser, session: Session
) -> Asset:
    asset = await session.scalar(
        select(Asset)
        .join(Home, Home.id == Asset.home_id)
        .where(Asset.id == asset_id, Home.owner_id == user.user_id)
    )
    if asset is None:
        raise NotFoundError("Asset not found")
    if body.room_id:
        await require_room_in_home(session, body.room_id, asset.home_id)
    for field, value in body.model_dump(exclude_unset=True).items():
        setattr(asset, field, value)
    await session.commit()
    return asset


@router.get("/assets/qr/{qr_code_token}", response_model=AssetOut)
async def get_asset_by_qr(qr_code_token: TokenPath, user: AuthUser, session: Session) -> Asset:
    asset = await session.scalar(
        select(Asset)
        .join(Home, Home.id == Asset.home_id)
        .where(Asset.qr_code_token == qr_code_token, Home.owner_id == user.user_id)
    )
    if asset is None:
        raise NotFoundError("Asset not found")
    return asset


@router.get("/homes/{home_id}/timeline")
async def get_timeline(
    home_id: UUID, user: AuthUser, session: Session, limit: Limit = 20, offset: Offset = 0
) -> Page[TimelineEntry]:
    """Newest first."""
    await get_owned_home(session, home_id, user)
    shared = (
        Job.id.label("job_id"),
        Job.asset_id,
        Job.title,
        cast(Job.category, String).label("category"),
        cast(Job.job_source, String).label("job_source"),
        Job.final_amount_inr,
    )
    warranty_status = func.coalesce(
        # Same rule as Warranty.effective_status.
        select(literal(WarrantyStatus.EXPIRED.value))
        .where(Warranty.status == WarrantyStatus.ACTIVE, Warranty.expires_at <= utcnow())
        .correlate(Warranty)
        .scalar_subquery(),
        cast(Warranty.status, String),
    )
    feed = union_all(
        select(
            literal(TimelineEventType.JOB_CREATED.value).label("event_type"),
            Job.created_at.label("occurred_at"),
            Job.id.label("entity_id"),
            *shared,
            cast(Job.status, String).label("status"),
            cast(null(), String).label("certificate_code"),
        ).where(Job.home_id == home_id),
        select(
            literal(TimelineEventType.PROOF_SUBMITTED.value),
            JobProof.submitted_at,
            JobProof.id,
            *shared,
            cast(Job.status, String),
            cast(null(), String),
        )
        .join(Job, Job.id == JobProof.job_id)
        .where(Job.home_id == home_id),
        select(
            literal(TimelineEventType.WARRANTY_ISSUED.value),
            Warranty.starts_at,
            Warranty.id,
            *shared,
            warranty_status,
            Warranty.certificate_code,
        )
        .join(Job, Job.id == Warranty.job_id)
        .where(Warranty.home_id == home_id),
    ).subquery()
    total = await session.scalar(select(func.count()).select_from(feed))
    rows = await session.execute(
        select(feed)
        .order_by(feed.c.occurred_at.desc(), feed.c.entity_id)
        .limit(limit)
        .offset(offset)
    )
    return Page(
        items=[TimelineEntry.model_validate(row) for row in rows],
        total=total or 0,
        limit=limit,
        offset=offset,
    )
