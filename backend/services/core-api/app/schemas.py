from datetime import date, datetime
from enum import StrEnum
from typing import Annotated, Literal, Self
from uuid import UUID

from fastapi import Path
from pydantic import (
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    field_validator,
    model_validator,
)

from app.models import (
    AcType,
    AssetCategory,
    AssetHealth,
    ConsentKind,
    JobSource,
    JobStatus,
    Language,
    PaymentKind,
    PaymentStatus,
    PriceSource,
    PriceStatus,
    QuoteFilePurpose,
    QuoteItem,
    QuoteStatus,
    Verdict,
    VerdictSource,
    WarrantyStatus,
)
from app.services.places import find_city, find_state
from app.services.price_book import PriceLevel, today_in_india
from app.services.quote_rules import ReviewFlag

MAX_AMOUNT_INR = 10_000_000


def _text(max_length: int) -> StringConstraints:
    # Postgres text cannot hold NUL.
    return StringConstraints(
        strip_whitespace=True, min_length=1, max_length=max_length, pattern=r"^[^\x00]*$"
    )


Str20 = Annotated[str, _text(20)]
Str40 = Annotated[str, _text(40)]
Str80 = Annotated[str, _text(80)]
Str120 = Annotated[str, _text(120)]
Str160 = Annotated[str, _text(160)]
Str300 = Annotated[str, _text(300)]
Str600 = Annotated[str, _text(600)]
Str1000 = Annotated[str, _text(1000)]
LongText = Annotated[str, _text(4000)]
Phone = Annotated[str, StringConstraints(pattern=r"^\+?[0-9]{10,15}$")]
PhotoKey = Annotated[
    str, StringConstraints(max_length=256, pattern=r"^[A-Za-z0-9_-]+([/.][A-Za-z0-9_-]+)*$")
]
TokenPath = Annotated[str, Path(pattern=r"^[A-Za-z0-9_-]{1,64}$")]


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Output(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class Page[T](BaseModel):
    items: list[T]
    total: int
    limit: int
    offset: int


# --- Homes -----------------------------------------------------------------


class HomeCreate(Input):
    nickname: Str80
    address_line: Str300
    city: Str80
    society_name: Str120 | None = None
    flat_number: Str40 | None = None


class RoomCreate(Input):
    name: Str80
    floor: Str20 | None = None


class AssetCreate(Input):
    category: AssetCategory
    room_id: UUID | None = None
    brand: Str80 | None = None
    model_number: Str80 | None = None
    serial_number: Str80 | None = None
    purchase_date: date | None = None
    warranty_expiry: date | None = None
    health_status: AssetHealth = AssetHealth.HEALTHY
    last_serviced_at: AwareDatetime | None = None


class AssetUpdate(Input):
    """Omitted fields are unchanged; null clears a nullable field."""

    # Not nullable, so null is rejected. The defaults are never applied.
    category: AssetCategory = AssetCategory.OTHER
    health_status: AssetHealth = AssetHealth.HEALTHY
    room_id: UUID | None = None
    brand: Str80 | None = None
    model_number: Str80 | None = None
    serial_number: Str80 | None = None
    purchase_date: date | None = None
    warranty_expiry: date | None = None
    last_serviced_at: AwareDatetime | None = None


class RoomOut(Output):
    id: UUID
    home_id: UUID
    name: str
    floor: str | None


class AssetOut(Output):
    id: UUID
    home_id: UUID
    room_id: UUID | None
    category: AssetCategory
    brand: str | None
    model_number: str | None
    serial_number: str | None
    purchase_date: date | None
    warranty_expiry: date | None
    qr_code_token: str
    health_status: AssetHealth
    last_serviced_at: datetime | None
    ac_type: AcType | None
    tonnage: float | None
    is_inverter: bool | None
    purchase_year: int | None


class HomeOut(Output):
    id: UUID
    owner_id: UUID
    nickname: str
    address_line: str
    city: str
    society_name: str | None
    flat_number: str | None
    home_health_score: int
    public_passport_slug: str
    created_at: datetime


class HomeDetail(HomeOut):
    rooms: list[RoomOut]
    assets: list[AssetOut]


class HomeSummary(BaseModel):
    home_health_score: int
    active_warranty_count: int
    verified_repair_count: int
    total_spend_inr: int = Field(description="Final amounts of approved and completed jobs")


# The passport is readable by anyone with the link: no IDs, address, serial
# numbers, QR tokens or people.


class PassportRoom(Output):
    name: str
    floor: str | None


class PassportAsset(Output):
    category: AssetCategory
    room_name: str | None
    brand: str | None
    model_number: str | None
    health_status: AssetHealth
    warranty_expiry: date | None
    last_serviced_at: datetime | None


class PassportWarranty(Output):
    certificate_code: str
    job_title: str
    category: AssetCategory
    duration_days: int
    starts_at: datetime
    expires_at: datetime


class PassportOut(Output):
    nickname: str
    city: str
    home_health_score: int
    rooms: list[PassportRoom]
    assets: list[PassportAsset]
    verified_repair_count: int
    active_warranties: list[PassportWarranty]


class TimelineEventType(StrEnum):
    JOB_CREATED = "JOB_CREATED"
    PROOF_SUBMITTED = "PROOF_SUBMITTED"
    WARRANTY_ISSUED = "WARRANTY_ISSUED"


class TimelineEntry(Output):
    event_type: TimelineEventType
    occurred_at: datetime
    entity_id: UUID
    job_id: UUID
    asset_id: UUID | None
    title: str
    category: AssetCategory
    job_source: JobSource
    final_amount_inr: int | None
    status: str = Field(description="The warranty's for WARRANTY_ISSUED, otherwise the job's")
    certificate_code: str | None = Field(description="Only for WARRANTY_ISSUED")


# --- Jobs ------------------------------------------------------------------


class JobCreate(Input):
    home_id: UUID
    asset_id: UUID | None = None
    job_source: JobSource
    category: AssetCategory
    title: Str160
    description: LongText
    ai_diagnosis_id: UUID | None = None
    estimated_min_inr: int = Field(default=0, ge=0, le=MAX_AMOUNT_INR)
    estimated_max_inr: int = Field(default=0, ge=0, le=MAX_AMOUNT_INR)

    @model_validator(mode="after")
    def _check_range(self) -> Self:
        if self.estimated_max_inr < self.estimated_min_inr:
            raise ValueError("estimated_max_inr must not be below estimated_min_inr")
        return self


class JobAssign(Input):
    worker_id: UUID


class JobApprove(Input):
    warranty_days: Literal[30, 60, 90] = 30


class ProofSubmit(Input):
    before_photo_keys: list[PhotoKey] = Field(min_length=1, max_length=10)
    part_photo_keys: list[PhotoKey] = Field(default=[], max_length=10)
    after_photo_keys: list[PhotoKey] = Field(min_length=1, max_length=10)
    invoice_photo_key: PhotoKey | None = None
    final_amount_inr: int = Field(gt=0, le=MAX_AMOUNT_INR)
    notes: LongText | None = None
    external_worker_name: Str120 | None = None
    external_worker_phone: Phone | None = None


class ProofOut(Output):
    id: UUID
    submitted_by_worker_id: UUID | None
    external_worker_name: str | None
    external_worker_phone: str | None
    before_photo_keys: list[str]
    part_photo_keys: list[str]
    after_photo_keys: list[str]
    invoice_photo_key: str | None
    notes: str | None
    submitted_at: datetime
    approved_at: datetime | None
    approved_by_id: UUID | None


class WarrantyOut(Output):
    id: UUID
    job_id: UUID
    home_id: UUID
    asset_id: UUID | None
    worker_id: UUID | None
    duration_days: int
    starts_at: datetime
    expires_at: datetime
    status: WarrantyStatus = Field(validation_alias="effective_status")
    certificate_code: str


class HomeWarrantyOut(WarrantyOut):
    job_title: str
    category: AssetCategory


class JobOut(Output):
    id: UUID
    home_id: UUID
    asset_id: UUID | None
    created_by_id: UUID
    worker_id: UUID | None
    job_source: JobSource
    category: AssetCategory
    title: str
    description: str
    ai_diagnosis_id: UUID | None
    estimated_min_inr: int
    estimated_max_inr: int
    final_amount_inr: int | None
    status: JobStatus
    worker_magic_token: str
    created_at: datetime
    updated_at: datetime


class JobDetail(JobOut):
    proof: ProofOut | None
    warranty: WarrantyOut | None


class JobApproveOut(BaseModel):
    job: JobDetail
    escrow_release_requested: bool


class WorkerJobCard(Output):
    """All that a magic-link holder sees."""

    title: str
    description: str
    category: AssetCategory
    job_source: JobSource
    status: JobStatus
    home_nickname: str
    society_name: str | None
    # Enough to find the door with the society. The street address is never included.
    flat_number: str | None
    city: str
    asset_brand: str | None
    asset_model_number: str | None
    can_submit_proof: bool


# --- Quote checks ------------------------------------------------------------

MAX_QUOTE_LINE_PAISE = 100_000_000  # ₹10 lakh
# Made by the phone: 32 random bytes in URL-safe base64.
UpiId = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True,
        max_length=100,
        pattern=r"^[A-Za-z0-9][A-Za-z0-9._-]{1,79}@[A-Za-z][A-Za-z0-9]{1,18}$",
    ),
]
DeviceKey = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{43}$")]


class QuoteCheckCreate(Input):
    home_id: UUID
    asset_id: UUID
    ac_type: AcType
    tonnage: float = Field(ge=0.5, le=5)
    is_inverter: bool
    purchase_year: int = Field(ge=1990, le=2100, description="About when the AC was bought")


class QuoteAppliance(Output):
    """Enough for the technician to see that this is the right AC. No address or names."""

    brand: str | None
    model_number: str | None
    ac_type: AcType | None
    tonnage: float | None
    is_inverter: bool | None


class QuoteCheckOut(Output):
    id: UUID
    home_id: UUID
    asset: QuoteAppliance
    status: QuoteStatus
    result: Verdict | None = Field(description="The verdict on the whole quote, once there is one")
    opened_at: datetime | None
    sent_at: datetime | None
    created_at: datetime


class QuoteLineIn(Input):
    item: QuoteItem
    description: Str120 | None = None
    amount_paise: int = Field(gt=0, le=MAX_QUOTE_LINE_PAISE)

    @model_validator(mode="after")
    def _check_description(self) -> Self:
        if (self.item is QuoteItem.OTHER) != (self.description is not None):
            raise ValueError("description is required for 'other', and only for it")
        return self


class QuoteLineOut(Output):
    id: UUID
    item: QuoteItem
    description: str | None
    amount_paise: int
    added_by_reviewer: bool = Field(description="Read from the photo of the quote, not typed in")
    verdict: Verdict | None
    fair_min_paise: int | None
    fair_max_paise: int | None
    reason: str | None


class QuoteFileOut(Output):
    id: UUID
    purpose: QuoteFilePurpose
    is_live: bool = Field(description="Taken with the link page's own camera, not from a gallery")
    capture_code: str | None
    created_at: datetime


class QuoteVerdictOut(Output):
    reason: str
    ask: str | None = Field(description="What to ask the technician")
    created_at: datetime


class QuoteOutcomeOut(Output):
    original_amount_paise: int = Field(description="The first quote for this repair")
    final_amount_paise: int = Field(description="What the technician was paid in the end")
    is_fixed: bool
    recorded_at: datetime


class QuoteCheckDetail(QuoteCheckOut):
    link_token: str
    link_expires_at: datetime
    lines: list[QuoteLineOut]
    files: list[QuoteFileOut]
    review_due_at: datetime | None
    verdict: QuoteVerdictOut | None
    decided_at: datetime | None
    revision_of_id: UUID | None = Field(description="The earlier quote for the same repair")
    next_version_id: UUID | None = Field(description="The check that waits for the new quote")
    technician_upi_id: str | None = Field(description="Where the technician wants to be paid")
    paid_at: datetime | None = Field(description="When HomeCare's fee was settled")
    is_paid_by_plan: bool
    outcome: QuoteOutcomeOut | None


class QuoteDecision(Input):
    decision: Literal["APPROVE", "REVISE", "REJECT"]


class QuoteOutcomeIn(Input):
    final_amount_paise: int = Field(ge=0, le=2_000_000_000, description="All the technician got")
    is_fixed: bool


# --- HomeCare's fee ------------------------------------------------------------


class Prices(BaseModel):
    """Shown before anyone pays. The technician is paid separately, and directly."""

    check_paise: int
    plan_paise: int
    plan_checks: int
    is_open: bool = Field(description="Whether HomeCare can take payments at all")
    is_test: bool = Field(description="No real money moves")


class PlanOut(BaseModel):
    home_id: UUID
    checks_total: int
    checks_left: int
    ends_at: datetime


class FeeChoice(Input):
    kind: PaymentKind


class PaymentOut(Output):
    id: UUID
    kind: PaymentKind
    home_id: UUID
    quote_check_id: UUID | None
    amount_paise: int
    status: PaymentStatus
    link_url: str
    expires_at: datetime
    paid_at: datetime | None


class PriceRangeOut(Output):
    """The middle half of the real prices for one item."""

    item: QuoteItem
    level: PriceLevel
    place: str
    count: int
    low_paise: int
    median_paise: int
    high_paise: int
    latest_on: date
    is_low_data: bool


# Reviewers see the quote and its city, but no names, phone numbers or address.


class ReviewOut(Output):
    id: UUID
    asset: QuoteAppliance
    city: str
    status: QuoteStatus
    result: Verdict | None
    sent_at: datetime
    review_due_at: datetime
    reviewer_name: str | None
    is_mine: bool


class ReviewVerdictOut(QuoteVerdictOut):
    note: str | None
    source: VerdictSource


class ReviewDetail(ReviewOut):
    purchase_year: int | None
    lines: list[QuoteLineOut]
    files: list[QuoteFileOut]
    flags: list[ReviewFlag]
    price_ranges: list[PriceRangeOut] = Field(
        description="What each item usually costs here, for items in the price book"
    )
    verdict: ReviewVerdictOut | None
    revision_of_id: UUID | None
    asked: str | None = Field(description="What the family asked after an earlier quote")


class ReviewClaim(Input):
    take_over: bool = Field(default=False, description="Even if another reviewer has started")


class Judgement(Input):
    verdict: Verdict
    fair_min_paise: int | None = Field(default=None, gt=0, le=MAX_QUOTE_LINE_PAISE)
    fair_max_paise: int | None = Field(default=None, gt=0, le=MAX_QUOTE_LINE_PAISE)
    reason: Str300 | None = None

    @model_validator(mode="after")
    def _check_judgement(self) -> Self:
        low, high = self.fair_min_paise, self.fair_max_paise
        if self.verdict is Verdict.OVERPRICED:
            if low is None or high is None or low > high:
                raise ValueError("an overpriced item needs a fair range, lowest price first")
        elif low is not None or high is not None:
            raise ValueError("only an overpriced item has a fair range")
        if self.reason is None and self.verdict is not Verdict.FAIR:
            raise ValueError("reason is required unless the item is fair")
        return self


class JudgedLine(Judgement):
    line_id: UUID


class AddedLine(QuoteLineIn, Judgement):
    """An item that the reviewer read from the photo of the quote."""


class VerdictIn(Input):
    """The verdict on the whole quote follows from its items."""

    lines: list[JudgedLine] = Field(default=[], max_length=20)
    added_lines: list[AddedLine] = Field(default=[], max_length=20)
    reason: Str600
    ask: Str300 | None = None
    note: Str1000 | None = None


# --- Price book --------------------------------------------------------------


class PricePointIn(Input):
    """One real price. `final_amount_paise` is what was paid in the end, if known."""

    item: QuoteItem = Field(description="Anything but 'other', which can't be compared")
    quoted_amount_paise: int = Field(gt=0, le=MAX_QUOTE_LINE_PAISE)
    final_amount_paise: int | None = Field(default=None, gt=0, le=MAX_QUOTE_LINE_PAISE)
    city: Str80
    state: Str40 | None = Field(default=None, description="Known already for larger cities")
    area: Str80 | None = None
    brand: Str80 | None = None
    ac_type: AcType | None = None
    tonnage: float | None = Field(default=None, ge=0.5, le=5)
    is_inverter: bool | None = None
    ac_age_years: int | None = Field(default=None, ge=0, le=40)
    fault_category: Str80 | None = None
    quoted_on: date = Field(ge=date(2000, 1, 1))

    @field_validator("item")
    @classmethod
    def _check_item(cls, item: QuoteItem) -> QuoteItem:
        if item is QuoteItem.OTHER:
            raise ValueError("'other' can't be compared")
        return item

    @field_validator("state")
    @classmethod
    def _check_state(cls, name: str | None) -> str | None:
        if name is not None and find_state(name) is None:
            raise ValueError("no such state in India")
        return name and find_state(name)

    @field_validator("quoted_on")
    @classmethod
    def _check_date(cls, day: date) -> date:
        if day > today_in_india():
            raise ValueError("is in the future")
        return day

    @model_validator(mode="after")
    def _tidy_place(self) -> Self:
        self.city, known_state = find_city(self.city)
        self.state = self.state or known_state
        return self


class PricePointOut(Output):
    id: UUID
    item: QuoteItem
    quoted_amount_paise: int
    final_amount_paise: int | None
    city: str
    state: str | None
    area: str | None
    brand: str | None
    ac_type: AcType | None
    tonnage: float | None
    is_inverter: bool | None
    ac_age_years: int | None
    fault_category: str | None
    quoted_on: date
    source: PriceSource
    status: PriceStatus
    quote_check_id: UUID | None = Field(description="The check it comes from, if any")
    verdict: Verdict | None = Field(description="How the reviewer of that check judged it")


class PricePointChange(Input):
    status: Literal["IN_USE", "LEFT_OUT"]


class PriceCity(BaseModel):
    city: str
    count: int


class PriceBook(BaseModel):
    ranges: list[PriceRangeOut]
    cities: list[PriceCity] = Field(description="With prices in use, the most first")
    waiting: int = Field(description="Prices from approved quotes that nobody looked at yet")


class PriceImport(Input):
    csv: str = Field(min_length=1, max_length=1_000_000)
    check_only: bool = Field(description="Only report what the file would add")


class PriceProblem(BaseModel):
    row: int = Field(description="As in a spreadsheet: the heading is row 1")
    column: str | None
    message: str


class PriceImportReport(BaseModel):
    new: int
    already_there: int
    problems: list[PriceProblem] = Field(description="The first 50")
    problem_count: int
    unused_columns: list[str]


# --- Metrics -------------------------------------------------------------------


class DayCount(BaseModel):
    day: date
    count: int


class PriceCount(BaseModel):
    city: str
    item: QuoteItem
    count: int


class Metrics(BaseModel):
    since: date
    paid_per_day: list[DayCount] = Field(description="Every day since then, also those with none")
    paid_by_plan: int = Field(description="Paid checks that a plan covered")
    plans_sold: int
    income_paise: int = Field(description="HomeCare's fees")
    approved: int
    revised: int
    rejected: int
    finished: int = Field(description="Repairs that the family said are fixed")
    changed: int = Field(description="Of those, how many ended at another price than first asked")
    saved_paise: int = Field(description="First asked minus finally paid, over all of those")
    verdicts: int
    verdicts_on_time: int = Field(description="Within 30 minutes of working hours")
    median_verdict_minutes: int | None = Field(description="Nights included")
    suggested_items: int = Field(description="Items with a suggestion from the rules or prices")
    agreed_items: int = Field(description="Of those, how many the reviewer judged the same")
    price_counts: list[PriceCount] = Field(description="Prices in use, by city and item")


# --- For the technician or parent ----------------------------------------------


class ConsentText(Input):
    """The text that someone agreed to."""

    notice_version: Annotated[str, StringConstraints(pattern=r"^[0-9-]{10}$")]
    language: Language


class QuoteLinkStart(Input):
    device_key: DeviceKey
    consent: ConsentText = Field(
        description="From the person who lives there: photos and videos of their home may be taken"
    )


class QuoteSend(Input):
    lines: list[QuoteLineIn] = Field(default=[], max_length=20)
    upi_id: UpiId | None = Field(default=None, description="Where the technician wants the money")


class GuestQuote(Output):
    """All that the link's holder sees."""

    status: QuoteStatus
    asset: QuoteAppliance
    asked: str | None = Field(description="What the family asked after an earlier quote")


class QuoteUploadLookup(Input):
    """In the body, not the path, because HTTP clients log URLs."""

    device_key: Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{1,64}$")]


class QuoteUploadOut(BaseModel):
    quote_check_id: UUID


class QuoteFileRegister(Input):
    id: UUID
    purpose: QuoteFilePurpose
    capture_code: Annotated[str, StringConstraints(pattern=r"^[0-9]{4}$")] | None


class InternalJobOut(Output):
    id: UUID
    home_id: UUID
    homeowner_id: UUID
    worker_id: UUID | None
    job_source: JobSource
    status: JobStatus
    estimated_min_inr: int
    estimated_max_inr: int
    final_amount_inr: int | None


class Contact(Output):
    id: UUID
    phone: str
    full_name: str | None


class QuoteNotificationContext(Output):
    """Who to notify about a quote check, and what to tell them."""

    appliance: str
    home_nickname: str
    status: QuoteStatus
    result: Verdict | None
    homeowner: Contact
    reviewers: list[Contact]


class ErasureOut(Output):
    """What ai-media-service has to delete. With a user, everything of theirs."""

    id: UUID
    user_id: UUID | None
    job_ids: list[UUID]
    quote_check_ids: list[UUID]


class JobNotificationContext(BaseModel):
    job_id: UUID
    job_title: str
    job_status: JobStatus
    home_nickname: str
    worker_magic_token: str
    homeowner: Contact
    worker: Contact | None
    warranty: WarrantyOut | None


class ExpiringWarranty(BaseModel):
    warranty_id: UUID
    certificate_code: str
    expires_at: datetime
    job_title: str
    home_nickname: str
    homeowner: Contact


# --- Login and workers -------------------------------------------------------

LoginPhone = Annotated[
    str,
    StringConstraints(pattern=r"^\+[1-9][0-9]{9,14}$"),
    Field(description="E.164, for example +919876543210"),
]
Role = Literal["homeowner", "tenant", "technician", "reviewer", "admin"]


class ConsentIn(ConsentText):
    kind: ConsentKind


class OtpRequest(Input):
    phone: LoginPhone


class OtpRequestOut(BaseModel):
    expires_in: int
    dev_otp: str | None = Field(description="The code itself, in development only")


class OtpVerify(Input):
    phone: LoginPhone
    otp: Annotated[str, StringConstraints(pattern=r"^[0-9]{6}$")]
    role: Literal["homeowner", "tenant", "technician"] = "homeowner"
    full_name: Str120 | None = None


class UserOut(Output):
    id: UUID
    phone: str
    role: Role
    full_name: str | None
    created_at: datetime
    has_accepted_notice: bool = Field(description="The privacy notice that is in force now")
    allows_home_media: bool = Field(description="Photos and videos from their home")


class TwoStepOut(BaseModel):
    """Staff only: log in with POST /auth/two-step, a code from the authenticator app."""

    ticket: str
    secret: str | None = Field(description="Once, to set up the app. Null when that was done")
    app_address: str | None = Field(description="The same as a QR code for the app")


class TwoStepVerify(Input):
    ticket: Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{43}$")]
    code: Annotated[str, StringConstraints(pattern=r"^[0-9]{6}$")]


class TokenOut(BaseModel):
    access_token: str
    token_type: Literal["bearer"] = "bearer"
    expires_in: int
    is_new_user: bool
    user: UserOut


class WorkerOut(Output):
    id: UUID
    full_name: str | None
    skills: list[AssetCategory]
    is_verified: bool
    rating_average: float | None
    rating_count: int
    completed_jobs_count: int


class ProofSubmitOut(BaseModel):
    status: JobStatus


class WorkerLinkLookup(Input):
    """In the body, not the path, because HTTP clients log URLs."""

    worker_magic_token: Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{1,64}$")]


class WorkerLinkOut(BaseModel):
    job_id: UUID
    can_submit_proof: bool
