from datetime import datetime
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import BigInteger, CheckConstraint, ForeignKey, Numeric, String, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base
from homecare_shared.crypto import EncryptedText, phone_hash
from homecare_shared.db import utcnow


# People who see other families' quotes. They log in with a second step.
STAFF_ROLES = ("reviewer", "admin")


def _hash_of_phone(context: Any) -> str | None:
    phone = context.get_current_parameters()["phone"]
    return phone and phone_hash(phone)


class User(Base):
    """After deletion only the ID, the role and the dates are left, for the records that name it."""

    __tablename__ = "users"

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    phone: Mapped[str | None] = mapped_column(EncryptedText("users.phone"))
    # Finds the account of a number. It is filled in with the number on sign-up.
    phone_hash: Mapped[str | None] = mapped_column(String(64), unique=True, default=_hash_of_phone)
    role: Mapped[str] = mapped_column(String(32))
    full_name: Mapped[str | None] = mapped_column(EncryptedText("users.full_name"))
    created_at: Mapped[datetime] = mapped_column(default=utcnow)
    deleted_at: Mapped[datetime | None]
    # Only for staff: the secret shared with their authenticator app, once they proved they have it.
    totp_secret: Mapped[str | None] = mapped_column(EncryptedText("users.totp_secret"))
    # The last time step whose code was used, so that no code works twice.
    totp_last_step: Mapped[int | None] = mapped_column(BigInteger)

    @property
    def is_staff(self) -> bool:
        return self.role in STAFF_ROLES


class WorkerProfile(Base):
    __tablename__ = "worker_profiles"
    __table_args__ = (CheckConstraint("rating_average BETWEEN 1 AND 5", name="rating_range"),)

    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), primary_key=True)
    completed_jobs_count: Mapped[int] = mapped_column(default=0, server_default="0")
    # AssetCategory values.
    skills: Mapped[list[str]] = mapped_column(
        JSONB, default=list, server_default=text("'[]'::jsonb")
    )
    is_verified: Mapped[bool] = mapped_column(default=False, server_default=text("false"))
    rating_average: Mapped[float | None] = mapped_column(Numeric(2, 1, asdecimal=False))
    rating_count: Mapped[int] = mapped_column(default=0, server_default="0")
