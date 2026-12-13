"""A person's own data: what they agreed to, a copy of everything, and deleting it."""

from typing import Any

from fastapi import APIRouter

from app.deps import AuthUser, Links, Session
from app.models import AuditAction, AuditEvent, User
from app.schemas import ConsentIn, UserOut
from app.services.consents import describe_user, give_consent
from app.services.data_export import export_account
from app.services.erasure import delete_account, withdraw_home_media
from homecare_shared.auth import CurrentUser
from homecare_shared.exceptions import UnauthorizedError

router = APIRouter(prefix="/me", tags=["privacy"])


async def _account(session: Session, user: CurrentUser) -> User:
    record = await session.get(User, user.user_id, with_for_update=True)
    if record is None or record.deleted_at:
        raise UnauthorizedError("This user no longer exists", error_code="USER_NOT_FOUND")
    return record


@router.post("/consents")
async def agree(body: ConsentIn, user: AuthUser, session: Session) -> UserOut:
    """NOTICE is the privacy notice. HOME_MEDIA allows photos and videos from the home."""
    account = await _account(session, user)
    await give_consent(session, account.id, body.kind, body)
    await session.commit()
    return await describe_user(session, account)


@router.delete("/consents/home-media")
async def stop_home_media(user: AuthUser, session: Session) -> UserOut:
    """Also deletes every photo and video from this person's quote checks."""
    account = await _account(session, user)
    await withdraw_home_media(session, account.id)
    await session.commit()
    return await describe_user(session, account)


@router.get("/export")
async def export_my_data(user: AuthUser, session: Session) -> dict[str, list[dict[str, Any]]]:
    """Photos, messages and diagnoses are in ai-media-service's own export."""
    account = await _account(session, user)
    data = await export_account(session, account.id)
    session.add(AuditEvent(action=AuditAction.DATA_EXPORTED, user_id=account.id))
    await session.commit()
    return data


@router.delete("", status_code=204)
async def delete_my_account(user: AuthUser, session: Session, links: Links) -> None:
    """Can't be undone. The files follow within an hour. Log out afterwards."""
    account = await _account(session, user)
    await delete_account(session, links, account)
    await session.commit()
