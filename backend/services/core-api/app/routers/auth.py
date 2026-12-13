from typing import Annotated

from fastapi import APIRouter, Cookie, Header, Request, Response
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert

from app.deps import AuthUser, Session
from app.models import User, WorkerProfile
from app.schemas import (
    OtpRequest,
    OtpRequestOut,
    OtpVerify,
    TokenOut,
    TwoStepOut,
    TwoStepVerify,
    UserOut,
)
from app.services import two_step
from app.services.consents import describe_user
from app.services.otp import OTP_SECONDS, request_otp, verify_otp
from app.services.sessions import REFRESH_COOKIE, end_session, retire_token, start_session
from homecare_shared.auth import CurrentUser, create_access_token, get_auth_settings
from homecare_shared.crypto import phone_hash
from homecare_shared.exceptions import UnauthorizedError

router = APIRouter(prefix="/auth", tags=["auth"])

RefreshCookie = Annotated[str | None, Cookie(alias=REFRESH_COOKIE, include_in_schema=False)]


async def _token_response(session: Session, user: User, *, is_new_user: bool = False) -> TokenOut:
    assert user.phone is not None
    token = create_access_token(CurrentUser(user_id=user.id, role=user.role, phone=user.phone))
    return TokenOut(
        access_token=token,
        expires_in=get_auth_settings().jwt_access_ttl_seconds,
        is_new_user=is_new_user,
        user=await describe_user(session, user),
    )


@router.post("/request-otp")
async def request_login_code(
    body: OtpRequest,
    request: Request,
    x_real_ip: Annotated[str | None, Header(include_in_schema=False)] = None,
) -> OtpRequestOut:
    """The answer is the same whether or not the number has an account."""
    state = request.app.state
    dev_otp = await request_otp(state.redis, state.otp_sender, body.phone, x_real_ip)
    return OtpRequestOut(expires_in=OTP_SECONDS, dev_otp=dev_otp)


@router.post("/verify-otp")
async def verify_login_code(
    body: OtpVerify, request: Request, response: Response, session: Session
) -> TokenOut | TwoStepOut:
    """Log in, or sign up if the number is new. `role` and `full_name` only apply to sign-up.

    Also sets the httpOnly cookie that POST /auth/refresh uses. Reviewers and admins get a
    ticket instead, for POST /auth/two-step.
    """
    redis = request.app.state.redis
    await verify_otp(redis, body.phone, body.otp)
    created_id = await session.scalar(
        insert(User)
        .values(phone=body.phone, role=body.role, full_name=body.full_name)
        .on_conflict_do_nothing(index_elements=[User.phone_hash])
        .returning(User.id)
    )
    if created_id and body.role == "technician":
        session.add(WorkerProfile(user_id=created_id))
    await session.commit()

    query = select(User).where(User.phone_hash == phone_hash(body.phone))
    user = (await session.scalars(query)).one()
    if user.is_staff:
        return await two_step.start(redis, user)
    await start_session(redis, response, user.id)
    return await _token_response(session, user, is_new_user=created_id is not None)


@router.post("/two-step")
async def finish_two_step_login(
    body: TwoStepVerify, request: Request, response: Response, session: Session
) -> TokenOut:
    """The code from the authenticator app. The first one also finishes setting the app up."""
    redis = request.app.state.redis
    user = await two_step.finish(redis, session, body.ticket, body.code)
    await session.commit()
    await start_session(redis, response, user.id)
    return await _token_response(session, user)


@router.post("/refresh")
async def refresh_access_token(
    request: Request, response: Response, session: Session, refresh_token: RefreshCookie = None
) -> TokenOut:
    """Exchange the refresh cookie for a new access token and a new cookie."""
    redis = request.app.state.redis
    user_id = await retire_token(redis, refresh_token) if refresh_token else None
    user = await session.get(User, user_id) if user_id else None
    # Staff without an authenticator app logged in before it was needed, or had it reset.
    if user is None or user.deleted_at or (user.is_staff and user.totp_secret is None):
        raise UnauthorizedError("Your session has ended. Log in again.", error_code="SESSION_ENDED")
    await start_session(redis, response, user.id)
    return await _token_response(session, user)


@router.post("/logout", status_code=204)
async def log_out(
    request: Request, response: Response, refresh_token: RefreshCookie = None
) -> None:
    """Ends this browser's session. An access token already issued lasts until it expires."""
    await end_session(request.app.state.redis, response, refresh_token)


@router.get("/me")
async def get_me(user: AuthUser, session: Session) -> UserOut:
    record = await session.get(User, user.user_id)
    if record is None or record.deleted_at:
        raise UnauthorizedError("This user no longer exists", error_code="USER_NOT_FOUND")
    return await describe_user(session, record)
