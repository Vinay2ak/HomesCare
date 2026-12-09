import secrets

# No 0/O or 1/I/L: these codes are read aloud and typed by hand.
_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"


def _code(length: int) -> str:
    return "".join(secrets.choice(_ALPHABET) for _ in range(length))


def new_secret_token() -> str:
    """256 bits: possession of the token is the only credential."""
    return secrets.token_urlsafe(32)


def new_passport_slug() -> str:
    return _code(12).lower()


def new_certificate_code() -> str:
    return f"HC-WR-{_code(6)}"
