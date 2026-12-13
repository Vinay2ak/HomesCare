"""The price book: only admins add prices and decide which ones count."""

from uuid import UUID

from fastapi import APIRouter
from sqlalchemy import func, select

from app.deps import Admin, Limit, Offset, Session
from app.models import PricePoint, PriceSource, PriceStatus
from app.schemas import (
    Page,
    PriceBook,
    PriceCity,
    PriceImport,
    PriceImportReport,
    PricePointChange,
    PricePointIn,
    PricePointOut,
    PriceRangeOut,
    Str80,
)
from app.services.price_book import add_prices, count_known, price_ranges, with_fingerprints
from app.services.price_import import MAX_PROBLEMS, read_price_file
from homecare_shared.exceptions import AppError, ConflictError, NotFoundError

router = APIRouter(prefix="/price-book", tags=["price book"])


@router.get("")
async def get_price_book(user: Admin, session: Session, city: Str80 | None = None) -> PriceBook:
    """The fair range of every item, in a city or in all of India."""
    cities = await session.execute(
        select(PricePoint.city, func.count())
        .where(PricePoint.status == PriceStatus.IN_USE)
        .group_by(PricePoint.city)
        .order_by(func.count().desc(), PricePoint.city)
    )
    waiting = await session.scalar(
        select(func.count()).where(PricePoint.status == PriceStatus.WAITING)
    )
    return PriceBook(
        ranges=[PriceRangeOut.model_validate(x) for x in await price_ranges(session, city)],
        cities=[PriceCity(city=name, count=count) for name, count in cities],
        waiting=waiting or 0,
    )


@router.get("/prices")
async def list_prices(
    user: Admin,
    session: Session,
    status: PriceStatus | None = None,
    limit: Limit = 20,
    offset: Offset = 0,
) -> Page[PricePointOut]:
    """The last added first."""
    where = [] if status is None else [PricePoint.status == status]
    total = await session.scalar(select(func.count()).select_from(PricePoint).where(*where))
    prices = await session.scalars(
        select(PricePoint)
        .where(*where)
        .order_by(PricePoint.created_at.desc(), PricePoint.id)
        .limit(limit)
        .offset(offset)
    )
    return Page(
        items=[PricePointOut.model_validate(price) for price in prices],
        total=total or 0,
        limit=limit,
        offset=offset,
    )


@router.post("/prices", status_code=201, response_model=PricePointOut)
async def add_price(body: PricePointIn, user: Admin, session: Session) -> PricePoint | None:
    added = await add_prices(
        session, with_fingerprints([body.model_dump()]), PriceSource.MANUAL, user.user_id
    )
    if not added:
        raise ConflictError(
            "This price is already in the book. If it is from another quote, add its area or brand.",
            error_code="PRICE_EXISTS",
        )
    await session.commit()
    return await session.get(PricePoint, added[0])


@router.patch("/prices/{price_id}", response_model=PricePointOut)
async def change_price(
    price_id: UUID, body: PricePointChange, user: Admin, session: Session
) -> PricePoint:
    """Use a price for the fair ranges, or leave it out. It can be changed back."""
    price = await session.get(PricePoint, price_id, with_for_update=True)
    if price is None:
        raise NotFoundError("Price not found")
    price.status = PriceStatus(body.status)
    price.decided_by_id = user.user_id
    await session.commit()
    return price


@router.post("/import")
async def import_prices(body: PriceImport, user: Admin, session: Session) -> PriceImportReport:
    """All of the file or nothing. `check_only` first shows what would happen."""
    file = read_price_file(body.csv)
    rows = with_fingerprints(price.model_dump() for price in file.prices)
    known = await count_known(session, rows) if rows else 0
    report = PriceImportReport(
        new=len(rows) - known,
        already_there=known,
        problems=file.problems[:MAX_PROBLEMS],
        problem_count=len(file.problems),
        unused_columns=file.unused_columns,
    )
    if body.check_only:
        return report
    if file.problems:
        raise AppError(
            "Correct the file first. Nothing was added.",
            status_code=422,
            error_code="PRICE_FILE_HAS_PROBLEMS",
        )
    added = await add_prices(session, rows, PriceSource.SEED, user.user_id)
    await session.commit()
    return report.model_copy(
        update={"new": len(added), "already_there": len(rows) - len(added)}
    )
