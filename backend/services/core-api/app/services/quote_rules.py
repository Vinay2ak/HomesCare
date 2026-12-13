"""What to suggest for a quoted item, and rules for the wording of a verdict.

They only suggest: the reviewer has seen the photos and decides.
"""

import re
from collections.abc import Collection
from datetime import timedelta
from enum import StrEnum

from app.models import QuoteItem, Verdict
from app.services.price_book import PriceRange
from homecare_shared.exceptions import AppError

GAS_REFILLS = frozenset({QuoteItem.GAS_REFILL_R32, QuoteItem.GAS_REFILL_R22})
# An AC does not use up gas, so a second refill this soon points to a leak.
RECENT_GAS = timedelta(days=180)

# From most to least important for the family.
SEVERITY = (
    Verdict.LEAK_TEST_FIRST,
    Verdict.GAUGE_PHOTO_FIRST,
    Verdict.OVERPRICED,
    Verdict.UNCLEAR,
    Verdict.FAIR,
)

_ABOUT_A_PERSON = re.compile(
    r"\b(fraud\w*|cheat\w*|scam\w*|thie(f|ves)|crooks?|liars?|dishonest\w*|con ?m[ae]n|thugs?"
    r"|loot\w*|chor|dhokh?a\w*|dhokeba+z)\b|चोर|धोख|ठग|लूट|झूठ",
    re.IGNORECASE,
)


class ReviewFlag(StrEnum):
    GAS_AGAIN_SOON = "GAS_AGAIN_SOON"
    GAS_WITHOUT_LEAK_WORK = "GAS_WITHOUT_LEAK_WORK"
    NO_GAUGE_PHOTO = "NO_GAUGE_PHOTO"


def find_flags(
    items: Collection[QuoteItem], *, has_gauge_photo: bool, had_gas_recently: bool
) -> list[ReviewFlag]:
    flags = []
    # Also without a typed gas refill: it may stand only in the photo of the quote.
    if had_gas_recently:
        flags.append(ReviewFlag.GAS_AGAIN_SOON)
    if not GAS_REFILLS.isdisjoint(items) and QuoteItem.LEAK_FIX_BRAZING not in items:
        flags.append(ReviewFlag.GAS_WITHOUT_LEAK_WORK)
    if not has_gauge_photo:
        flags.append(ReviewFlag.NO_GAUGE_PHOTO)
    return flags


def suggest(
    item: QuoteItem, amount_paise: int, flags: Collection[ReviewFlag], usual: PriceRange | None
) -> Verdict | None:
    """The gas rules come first: a fair price for gas that leaks out again is no help."""
    if item in GAS_REFILLS:
        if ReviewFlag.GAS_AGAIN_SOON in flags or ReviewFlag.GAS_WITHOUT_LEAK_WORK in flags:
            return Verdict.LEAK_TEST_FIRST
        if ReviewFlag.NO_GAUGE_PHOTO in flags:
            return Verdict.GAUGE_PHOTO_FIRST
    if usual is None:
        return None
    # More than a quarter above the top of the fair range.
    return Verdict.OVERPRICED if amount_paise * 4 > usual.high_paise * 5 else Verdict.FAIR


def overall(verdicts: Collection[Verdict]) -> Verdict:
    return min(verdicts, key=SEVERITY.index)


def require_fair_wording(*texts: str | None) -> None:
    """A verdict is about the quote. It must never call a technician a fraud."""
    for text in texts:
        if text and (found := _ABOUT_A_PERSON.search(text)):
            raise AppError(
                f"Write about the quote, not the person. Please replace “{found.group()}”.",
                status_code=422,
                error_code="ABOUT_A_PERSON",
            )
