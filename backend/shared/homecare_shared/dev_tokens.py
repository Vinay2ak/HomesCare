"""Print access tokens for fixed development users: python -m homecare_shared.dev_tokens"""

import sys
from uuid import UUID

from homecare_shared.auth import CurrentUser, create_access_token, get_auth_settings

DEV_USERS = (
    CurrentUser(user_id=UUID(int=1), role="homeowner", phone="+910000000001"),
    CurrentUser(user_id=UUID(int=2), role="technician", phone="+910000000002"),
    CurrentUser(user_id=UUID(int=3), role="admin", phone="+910000000003"),
    CurrentUser(user_id=UUID(int=4), role="tenant", phone="+910000000004"),
    CurrentUser(user_id=UUID(int=5), role="reviewer", phone="+910000000005"),
)


def require_development() -> None:
    if get_auth_settings().environment not in ("development", "test"):
        sys.exit("Refusing to issue development tokens outside development")


def main() -> None:
    require_development()
    for user in DEV_USERS:
        print(f"{user.role} ({user.user_id})\n{create_access_token(user)}\n")


if __name__ == "__main__":
    main()
