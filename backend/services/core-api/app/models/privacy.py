"""What people agreed to, what has to be erased, and who did what with personal data."""

from datetime import datetime
from enum import StrEnum
from uuid import UUID, uuid4

from sqlalchemy import CheckConstraint, ForeignKey, Index, String, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base
from homecare_shared.db import enum_type, utcnow


class ConsentKind(StrEnum):
    # The privacy notice, which covers the account itself.
    NOTICE = "NOTICE"
    # Photos and videos inside a home. Asked separately, and can be taken back.
    HOME_MEDIA = "HOME_MEDIA"


class Language(StrEnum):
    ENGLISH = "en"
    HINDI = "hi"


class Consent(Base):
    """Given by someone with an account, or on the link page by the person in the home."""

    __tablename__ = "consents"
    __table_args__ = (
        CheckConstraint("num_nonnulls(user_id, quote_check_id) = 1", name="one_giver"),
        Index(
            "uq_consents_current",
            "user_id",
            "kind",
            "notice_version",
            unique=True,
            postgresql_where=text("withdrawn_at IS NULL"),
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    kind: Mapped[ConsentKind] = mapped_column(enum_type(ConsentKind, "kind"))
    user_id: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"))
    quote_check_id: Mapped[UUID | None] = mapped_column(ForeignKey("quote_checks.id"), index=True)
    # Which text they saw, and in which language.
    notice_version: Mapped[str] = mapped_column(String(20))
    language: Mapped[Language] = mapped_column(enum_type(Language, "language"))
    given_at: Mapped[datetime] = mapped_column(default=utcnow)
    withdrawn_at: Mapped[datetime | None]


class Erasure(Base):
    """Files and messages that ai-media-service still has to delete. It asks every hour."""

    __tablename__ = "erasures"

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    # Everything that belongs to a deleted account. No foreign keys: these are only names.
    user_id: Mapped[UUID | None]
    job_ids: Mapped[list[str]] = mapped_column(JSONB, default=list)
    quote_check_ids: Mapped[list[str]] = mapped_column(JSONB, default=list)
    asked_at: Mapped[datetime] = mapped_column(default=utcnow)
    done_at: Mapped[datetime | None]


class AuditAction(StrEnum):
    DATA_EXPORTED = "DATA_EXPORTED"
    ACCOUNT_DELETED = "ACCOUNT_DELETED"
    HOME_MEDIA_WITHDRAWN = "HOME_MEDIA_WITHDRAWN"
    STAFF_LOGGED_IN = "STAFF_LOGGED_IN"
    TWO_STEP_SET_UP = "TWO_STEP_SET_UP"
    TWO_STEP_RESET = "TWO_STEP_RESET"


class AuditEvent(Base):
    """Append-only."""

    __tablename__ = "audit_log"

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    action: Mapped[AuditAction] = mapped_column(enum_type(AuditAction, "action"))
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), index=True)
    occurred_at: Mapped[datetime] = mapped_column(default=utcnow)
