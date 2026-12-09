"""Settings every service needs. Values come from environment variables."""

from typing import Literal

from pydantic import SecretStr

from homecare_shared.auth import AuthSettings


class ServiceSettings(AuthSettings):
    service_name: str
    db_schema: str
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR"] = "INFO"
    database_url: SecretStr
    redis_url: SecretStr
