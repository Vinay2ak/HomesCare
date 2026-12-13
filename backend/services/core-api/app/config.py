from functools import lru_cache
from typing import Self

from pydantic import SecretStr, field_validator, model_validator

from homecare_shared.crypto import CryptoSettings
from homecare_shared.settings import ServiceSettings


class Settings(ServiceSettings, CryptoSettings):
    service_name: str = "core-api"
    db_schema: str = "core"
    escrow_service_url: str
    # Where the family comes back to after paying.
    web_base_url: str = "http://localhost:3000"
    # All three from the Razorpay dashboard. Without them nobody can pay HomeCare's fee.
    razorpay_key_id: str | None = None
    razorpay_key_secret: SecretStr | None = None
    razorpay_webhook_secret: SecretStr | None = None
    # A pretend payment page instead of Razorpay, on which anyone can pay without money.
    payments_simulated: bool = False

    @field_validator(
        "razorpay_key_id", "razorpay_key_secret", "razorpay_webhook_secret", mode="before"
    )
    @classmethod
    def _empty_is_unset(cls, value: object) -> object:
        return value or None

    @model_validator(mode="after")
    def _check_payments(self) -> Self:
        if (self.razorpay_key_id is None) != (self.razorpay_key_secret is None):
            raise ValueError("set both RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET, or neither")
        if self.payments_simulated and self.environment in ("staging", "production"):
            raise ValueError("PAYMENTS_SIMULATED is only for development")
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]  # populated from the environment
