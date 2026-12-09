from typing import Annotated

from fastapi import APIRouter, Cookie, Request, Response
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert

from app.deps import AuthUser, Session
from app.models import User, WorkerProfile
from app.schemas import OtpRequest, OtpRequestOut, OtpVerify, TokenOut, UserOut
from app.services.otp import OTP_SECONDS, request_otp, verify_otp
from app.services.sessions import REFRESH_COOKIE, end_session, retire_token, start_session
from homecare_shared.auth import CurrentUser, create_access_token, get_auth_settings
from homecare_shared.exceptions import UnauthorizedError

router = APIRouter(prefix="/auth", tags=["auth"])

RefreshCookie = Annotated[str | None, Cookie(alias=REFRESH_COOKIE, include_in_schema=False)]


def _token_response(user: User, *, is_new_user: bool) -> TokenOut:
    token = create_access_token(CurrentUser(user_id=user.id, role=user.role, phone=user.phone))
    return TokenOut(
        access_token=token,
        expires_in=get_auth_settings().jwt_access_ttl_seconds,
        is_new_user=is_new_user,
        user=UserOut.model_validate(user),
    )


@router.post("/request-otp")
async def request_login_code(body: OtpRequest, request: Request) -> OtpRequestOut:
    """The answer is the same whether or not the number has an account."""
    state = request.app.state
    dev_otp = await request_otp(state.redis, state.otp_sender, body.phone)
    return OtpRequestOut(expires_in=OTP_SECONDS, dev_otp=dev_otp)


@router.post("/verify-otp")
async def verify_login_code(
    body: OtpVerify, request: Request, response: Response, session: Session
) -> TokenOut:
    """Log in, or sign up if the number is new. `role` and `full_name` only apply to sign-up.

    Also sets the httpOnly cookie that POST /auth/refresh uses.
    """
    await verify_otp(request.app.state.redis, body.phone, body.otp)
    created_id = await session.scalar(
        insert(User)
        .values(phone=body.phone, role=body.role, full_name=body.full_name)
        .on_conflict_do_nothing(index_elements=[User.phone])
        .returning(User.id)
    )
    if created_id and body.role == "technician":
        session.add(WorkerProfile(user_id=created_id))
    await session.commit()

    user = (await session.scalars(select(User).where(User.phone == body.phone))).one()
    await start_session(request.app.state.redis, response, user.id)
    return _token_response(user, is_new_user=created_id is not None)


@router.post("/refresh")
async def refresh_access_token(
    request: Request, response: Response, session: Session, refresh_token: RefreshCookie = None
) -> TokenOut:
    """Exchange the refresh cookie for a new access token and a new cookie."""
    redis = request.app.state.redis
    user_id = await retire_token(redis, refresh_token) if refresh_token else None
    user = await session.get(User, user_id) if user_id else None
    if user is None:
        raise UnauthorizedError("Your session has ended. Log in again.", error_code="SESSION_ENDED")
    await start_session(redis, response, user.id)
    return _token_response(user, is_new_user=False)


@router.post("/logout", status_code=204)
async def log_out(
    request: Request, response: Response, refresh_token: RefreshCookie = None
) -> None:
    """Ends this browser's session. An access token already issued lasts until it expires."""
    await end_session(request.app.state.redis, response, refresh_token)


@router.get("/me", response_model=UserOut)
async def get_me(user: AuthUser, session: Session) -> User:
    record = await session.get(User, user.user_id)
    if record is None:
        raise UnauthorizedError("This user no longer exists", error_code="USER_NOT_FOUND")
    return record
