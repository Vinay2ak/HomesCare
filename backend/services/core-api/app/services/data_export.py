"""Everything that core-api keeps about one person, as they would expect to see it."""

from typing import Any
from uuid import UUID

from sqlalchemy import Select, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import DeclarativeBase

from app.models import (
    Asset,
    Consent,
    Home,
    HomePlan,
    Job,
    JobProof,
    Payment,
    QuoteCheck,
    QuoteEvent,
    QuoteFile,
    QuoteLine,
    QuoteOutcome,
    QuoteVerdict,
    Room,
    User,
    Warranty,
    WorkerProfile,
)

# Keys that open something, what is only for HomeCare's own work, and other people's IDs.
LEFT_OUT = {
    "phone_hash", "totp_secret", "totp_last_step", "qr_code_token", "worker_magic_token",
    "link_token", "device_key_hash", "link_id", "link_url", "note", "suggested", "source",
    "reviewer_id", "approved_by_id",
}

Row = dict[str, Any]


async def _rows(session: AsyncSession, query: Select[Any]) -> list[Row]:
    def as_dict(record: DeclarativeBase) -> Row:
        return {
            column.key: getattr(record, column.key)
            for column in record.__mapper__.column_attrs
            if column.key not in LEFT_OUT
        }

    return [as_dict(record) for record in await session.scalars(query)]


async def export_account(session: AsyncSession, user_id: UUID) -> dict[str, list[Row]]:
    homes = select(Home.id).where(Home.owner_id == user_id)
    # A technician gets the repairs they did, without the home that they were in.
    jobs = select(Job.id).where(or_(Job.home_id.in_(homes), Job.worker_id == user_id))
    quotes = select(QuoteCheck.id).where(QuoteCheck.home_id.in_(homes))
    plans = select(Payment.plan_id).where(Payment.user_id == user_id)
    queries: dict[str, Select[Any]] = {
        "account": select(User).where(User.id == user_id),
        "technician_profile": select(WorkerProfile).where(WorkerProfile.user_id == user_id),
        "consents": select(Consent).where(
            or_(Consent.user_id == user_id, Consent.quote_check_id.in_(quotes))
        ),
        "homes": select(Home).where(Home.owner_id == user_id),
        "rooms": select(Room).where(Room.home_id.in_(homes)),
        "appliances": select(Asset).where(Asset.home_id.in_(homes)),
        "repairs": select(Job).where(Job.id.in_(jobs)),
        "repair_proofs": select(JobProof).where(JobProof.job_id.in_(jobs)),
        "warranties": select(Warranty).where(Warranty.job_id.in_(jobs)),
        "quote_checks": select(QuoteCheck).where(QuoteCheck.id.in_(quotes)),
        "quote_items": select(QuoteLine).where(QuoteLine.quote_check_id.in_(quotes)),
        "quote_files": select(QuoteFile).where(QuoteFile.quote_check_id.in_(quotes)),
        "quote_verdicts": select(QuoteVerdict).where(QuoteVerdict.quote_check_id.in_(quotes)),
        "quote_outcomes": select(QuoteOutcome).where(QuoteOutcome.quote_check_id.in_(quotes)),
        "quote_history": select(QuoteEvent).where(QuoteEvent.quote_check_id.in_(quotes)),
        "payments": select(Payment).where(Payment.user_id == user_id),
        "home_plans": select(HomePlan).where(HomePlan.id.in_(plans)),
    }
    return {name: await _rows(session, query) for name, query in queries.items()}
