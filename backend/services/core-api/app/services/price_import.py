"""Reading a price file that someone filled in by hand, with help for every mistake."""

import csv
import io
import re
from collections.abc import Callable
from datetime import date, datetime
from decimal import Decimal
from typing import Any, NamedTuple

from pydantic import ValidationError

from app.models import AcType, QuoteItem
from app.schemas import PricePointIn, PriceProblem

MAX_ROWS = 2000
MAX_PROBLEMS = 50


def _plain(text: str) -> str:
    return re.sub(r"[\W_]+", "", text.casefold())


ITEMS = {_plain(item): item for item in QuoteItem if item is not QuoteItem.OTHER}
YES_NO = {"yes": True, "y": True, "true": True, "1": True}
YES_NO |= {"no": False, "n": False, "false": False, "0": False}
DATES = ("%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y", "%d.%m.%Y", "%d-%b-%Y", "%d-%b-%y", "%d %b %Y")


def _paise(text: str) -> int:
    """"₹2,500" or "2500.50". Never through a float."""
    found = re.fullmatch(r"(?:₹|rs\.?|inr)?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)(?:/-)?", text, re.I)
    if not found:
        raise ValueError(text)
    return int(Decimal(found[1].replace(",", "")) * 100)


def _date(text: str) -> date:
    for form in DATES:
        try:
            return datetime.strptime(text, form).date()
        except ValueError:
            continue
    raise ValueError(text)


class Column(NamedTuple):
    field: str
    read: Callable[[str], Any]
    help: str
    required: bool = False


COLUMNS = {
    "item_code": Column(
        "item", lambda text: ITEMS[_plain(text)], "Use one of the item codes on this page.", True
    ),
    "quoted_amount": Column(
        "quoted_amount_paise", _paise, "Write the price in rupees, in digits.", True
    ),
    "final_amount": Column(
        "final_amount_paise", _paise, "Write the amount paid in rupees, or leave it empty."
    ),
    "city": Column("city", str, "Write the city, in up to 80 letters.", True),
    "state": Column("state", str, "Write the state's full name."),
    "area": Column("area", str, "Use up to 80 letters."),
    "brand": Column("brand", str, "Use up to 80 letters."),
    "ac_type": Column("ac_type", lambda text: AcType(text.upper()), "Write split or window."),
    "tonnage": Column(
        "tonnage",
        lambda text: float(re.sub(r"\s*t(on)?s?$", "", text.lower())),
        "Write the size in tons, from 0.5 to 5.",
    ),
    "inverter": Column("is_inverter", lambda text: YES_NO[text.lower()], "Write yes or no."),
    "ac_age_years": Column("ac_age_years", int, "Write whole years, from 0 to 40."),
    "fault_category": Column("fault_category", str, "Use up to 80 letters."),
    "date": Column(
        "quoted_on", _date, "Write the date as 2026-12-31 or 31-12-2026. It can't be in the future.", True
    ),
}
_COLUMN_OF = {column.field: name for name, column in COLUMNS.items()}


class PriceFile(NamedTuple):
    prices: list[PricePointIn]
    problems: list[PriceProblem]
    unused_columns: list[str]


def _unreadable(message: str) -> PriceFile:
    return PriceFile([], [PriceProblem(row=1, column=None, message=message)], [])


def _read_row(row: int, cells: dict[str, str]) -> PricePointIn | list[PriceProblem]:
    values: dict[str, Any] = {}
    wrong = []
    for name, column in COLUMNS.items():
        text = cells.get(name, "").strip()
        if not text:
            if column.required:
                wrong.append(name)
            continue
        try:
            values[column.field] = column.read(text)
        except (ValueError, KeyError):
            wrong.append(name)
    if not wrong:
        try:
            return PricePointIn.model_validate(values)
        except ValidationError as error:
            wrong = list(dict.fromkeys(_COLUMN_OF[str(e["loc"][0])] for e in error.errors()))
    return [PriceProblem(row=row, column=name, message=COLUMNS[name].help) for name in wrong]


def read_price_file(text: str) -> PriceFile:
    if text.startswith("PK") or "\x00" in text:
        return _unreadable("This is not a CSV file. In Excel, choose Save As, then CSV UTF-8.")
    text = text.removeprefix("﻿")
    heading = text.lstrip().split("\n", 1)[0]
    delimiter = max(",;\t", key=heading.count)
    reader = csv.reader(io.StringIO(text.lstrip(), newline=""), delimiter=delimiter)
    prices: list[PricePointIn] = []
    problems: list[PriceProblem] = []
    try:
        header = next(reader, [])
        names = [re.sub(r"\W+", "_", name.strip().lower()).strip("_") for name in header]
        missing = [name for name, column in COLUMNS.items() if column.required and name not in names]
        if missing:
            return _unreadable(f"The first row must have these columns: {', '.join(missing)}.")
        if twice := {name for name in names if name and names.count(name) > 1}:
            return _unreadable(f"This column is there twice: {', '.join(sorted(twice))}.")
        for count, cells in enumerate(reader, start=1):
            if count > MAX_ROWS:
                return _unreadable(f"The file has more than {MAX_ROWS} rows. Split it.")
            if not any(cell.strip() for cell in cells):
                continue
            # The row's number in a spreadsheet, where the heading is row 1.
            found = _read_row(count + 1, dict(zip(names, cells, strict=False)))
            if isinstance(found, PricePointIn):
                prices.append(found)
            else:
                problems += found
    except csv.Error:
        return _unreadable("This file can't be read as a table. Save it again as CSV UTF-8.")
    if not prices and not problems:
        return _unreadable("The file has no prices yet.")
    unused = [name.strip() for name, key in zip(header, names, strict=True) if key not in COLUMNS]
    return PriceFile(prices, problems, [name for name in unused if name])
