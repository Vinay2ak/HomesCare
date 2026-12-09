from uuid import UUID

from fastapi import APIRouter
from sqlalchemy import select

from app.deps import AuthUser, Session
from app.models import Job, Warranty, WarrantyStatus
from app.schemas import HomeWarrantyOut, WarrantyOut
from app.services.access import get_owned_home, lock_owned_warranty
from homecare_shared.exceptions import ConflictError

router = APIRouter(tags=["warranties"])


@router.get("/homes/{home_id}/warranties")
async def list_warranties(
    home_id: UUID, user: AuthUser, session: Session
) -> list[HomeWarrantyOut]:
    await get_owned_home(session, home_id, user)
    rows = await session.execute(
        select(Warranty, Job.title, Job.category)
        .join(Job, Job.id == Warranty.job_id)
        .where(Warranty.home_id == home_id)
        .order_by(Warranty.starts_at.desc(), Warranty.id)
    )
    return [
        HomeWarrantyOut(
            **WarrantyOut.model_validate(warranty).model_dump(exclude={"status"}),
            effective_status=warranty.effective_status,
            job_title=title,
            category=category,
        )
        for warranty, title, category in rows
    ]


@router.post("/warranties/{warranty_id}/claim", response_model=WarrantyOut)
async def claim_warranty(warranty_id: UUID, user: AuthUser, session: Session) -> Warranty:
    warranty = await lock_owned_warranty(session, warranty_id, user)
    status = warranty.effective_status
    if status is not WarrantyStatus.ACTIVE:
        raise ConflictError(
            f"This warranty is {status.lower()}", error_code=f"WARRANTY_{status}"
        )
    warranty.status = WarrantyStatus.CLAIMED
    await session.commit()
    return warranty
