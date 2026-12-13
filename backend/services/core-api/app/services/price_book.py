"""What a job usually costs, worked out only from real prices in the book.

The fair range is the middle half of the prices (25th to 75th percentile). Where a
city has too few prices, its state is used, and then all of India.
"""

import hashlib
from collections import Counter
from collections.abc import Iterable
from datetime import date
from enum import StrEnum
from typing import Any, NamedTuple
from uuid import UUID

from sqlalchemy import ColumnElement, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import PricePoint, PriceSource, PriceStatus, QuoteCheck, QuoteItem
from app.services.places import find_city
from app.services.review_hours import INDIA
from homecare_shared.db import utcnow

# Fewer prices than this are shown as "few prices".
ENOUGH_PRICES = 5
COUNTRY = "India"

AMOUNT = func.coalesce(PricePoint.final_amount_paise, PricePoint.quoted_amount_paise)


class PriceLevel(StrEnum):
    CITY = "CITY"
    STATE = "STATE"
    COUNTRY = "COUNTRY"


class PriceRange(NamedTuple):
    item: QuoteItem
    level: PriceLevel
    place: str
    count: int
    low_paise: int
    median_paise: int
    high_paise: int
    latest_on: date

    @property
    def is_low_data(self) -> bool:
        return self.count < ENOUGH_PRICES


def _whole_rupees(paise: float) -> int:
    return round(paise / 100) * 100


async def _ranges_at(
    session: AsyncSession, level: PriceLevel, place: str, *where: ColumnElement[bool]
) -> dict[QuoteItem, PriceRange]:
    quartiles = (func.percentile_cont(part).within_group(AMOUNT) for part in (0.25, 0.5, 0.75))
    rows = await session.execute(
        select(PricePoint.item, func.count(), *quartiles, func.max(PricePoint.quoted_on))
        .where(PricePoint.status == PriceStatus.IN_USE, *where)
        .group_by(PricePoint.item)
    )
    return {
        item: PriceRange(item, level, place, count, *map(_whole_rupees, quarters), latest)
        for item, count, *quarters, latest in rows
    }


def _best(ranges: list[PriceRange]) -> PriceRange:
    """The nearest place with enough prices, else the one with the most."""
    for found in ranges:
        if not found.is_low_data:
            return found
    return max(ranges, key=lambda found: found.count)


async def price_ranges(session: AsyncSession, city_name: str | None) -> list[PriceRange]:
    """One per item that has any price, for a city or for all of India."""
    levels = []
    if city_name:
        city, state = find_city(city_name)
        if state is None:
            # A city that is not in our list: an imported price may name its state.
            state = await session.scalar(
                select(PricePoint.state)
                .where(PricePoint.city == city, PricePoint.state.is_not(None))
                .order_by(PricePoint.state)
                .limit(1)
            )
        here = [PricePoint.city == city]
        if state:
            # Two states can have a city of the same name.
            here.append(PricePoint.state == state)
        levels.append(await _ranges_at(session, PriceLevel.CITY, city, *here))
        if state:
            levels.append(
                await _ranges_at(session, PriceLevel.STATE, state, PricePoint.state == state)
            )
    levels.append(await _ranges_at(session, PriceLevel.COUNTRY, COUNTRY))
    # All of India has every item that a smaller place has.
    return [
        _best([level[item] for level in levels if item in level])
        for item in QuoteItem
        if item in levels[-1]
    ]


# --- Adding prices --------------------------------------------------------------


def _hash(*parts: object) -> str:
    return hashlib.sha256("|".join(map(str, parts)).encode()).hexdigest()


def with_fingerprints(prices: Iterable[dict[str, Any]]) -> list[dict[str, Any]]:
    """Two equal rows in one file are two quotes. The same file again is not."""
    seen: Counter[str] = Counter()
    rows = []
    for price in prices:
        content = _hash(*(f"{name}={price[name]}".casefold() for name in sorted(price) if price[name] is not None))
        seen[content] += 1
        rows.append(price | {"fingerprint": _hash(content, seen[content])})
    return rows


async def count_known(session: AsyncSession, rows: list[dict[str, Any]]) -> int:
    fingerprints = [row["fingerprint"] for row in rows]
    known = await session.scalar(
        select(func.count()).where(PricePoint.fingerprint.in_(fingerprints))
    )
    return known or 0


async def add_prices(
    session: AsyncSession, rows: list[dict[str, Any]], source: PriceSource, user_id: UUID
) -> list[UUID]:
    """Skips what is already in the book. Returns the new ones."""
    if not rows:
        return []
    common = {"source": source, "status": PriceStatus.IN_USE, "decided_by_id": user_id}
    added = await session.scalars(
        insert(PricePoint)
        .on_conflict_do_nothing(index_elements=[PricePoint.fingerprint])
        .returning(PricePoint.id),
        [row | common for row in rows],
    )
    return list(added)


def remember_prices(session: AsyncSession, quote: QuoteCheck, city_name: str) -> None:
    """An approved quote's prices go to the book, where an admin decides if they count.

    Without the family's name or address: only the city and the AC.
    """
    assert quote.sent_at is not None
    city, state = find_city(city_name)
    asset, sent_on = quote.asset, quote.sent_at.astimezone(INDIA).date()
    for line in quote.lines:
        if line.item is QuoteItem.OTHER:
            continue
        session.add(
            PricePoint(
                item=line.item,
                quoted_amount_paise=line.amount_paise,
                city=city,
                state=state,
                brand=asset.brand,
                ac_type=asset.ac_type,
                tonnage=asset.tonnage,
                is_inverter=asset.is_inverter,
                ac_age_years=asset.purchase_year and max(sent_on.year - asset.purchase_year, 0),
                quoted_on=sent_on,
                source=PriceSource.CHECK,
                status=PriceStatus.WAITING,
                fingerprint=_hash("quote-line", line.id),
                quote_check_id=quote.id,
                verdict=line.verdict,
            )
        )


async def learn_final_prices(session: AsyncSession, quote: QuoteCheck, paid_paise: int) -> None:
    """What was really paid, where it is clear which item it belongs to.

    A price that already counts and now turns out different goes back to the admin.
    """
    points = list(
        await session.scalars(
            select(PricePoint).where(PricePoint.quote_check_id == quote.id).with_for_update()
        )
    )
    if paid_paise == sum(line.amount_paise for line in quote.lines):
        for point in points:
            point.final_amount_paise = point.quoted_amount_paise
    elif paid_paise > 0 and len(quote.lines) == len(points) == 1:
        points[0].final_amount_paise = paid_paise
        if points[0].status is PriceStatus.IN_USE:
            points[0].status = PriceStatus.WAITING


def today_in_india() -> date:
    return utcnow().astimezone(INDIA).date()
