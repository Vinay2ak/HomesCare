from datetime import datetime
from uuid import UUID, uuid4

from sqlalchemy import CheckConstraint, ForeignKey, Numeric, String, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base
from homecare_shared.db import utcnow


class User(Base):
    __tablename__ = "users"

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    phone: Mapped[str] = mapped_column(String(20), unique=True)
    role: Mapped[str] = mapped_column(String(32))
    full_name: Mapped[str | None] = mapped_column(String(120))
    created_at: Mapped[datetime] = mapped_column(default=utcnow)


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
