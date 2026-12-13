from functools import lru_cache
from typing import Self

from pydantic import Field, SecretStr, model_validator

from homecare_shared.crypto import CryptoSettings
from homecare_shared.settings import ServiceSettings


class Settings(ServiceSettings, CryptoSettings):
    service_name: str = "ai-media-service"
    db_schema: str = "ai"
    core_api_url: str
    # Where the web app is served, for links in messages.
    web_base_url: str

    s3_endpoint_url: str
    s3_public_endpoint_url: str
    s3_access_key: SecretStr
    s3_secret_key: SecretStr
    s3_region: str = "us-east-1"
    s3_bucket_name: str = "homecare-media"

    gemini_api_key: SecretStr = SecretStr("")
    gemini_model: str = "gemini-3.5-flash-lite"
    ai_mock_mode: bool = False
    ai_requests_per_hour: int = Field(default=30, gt=0)

    @property
    def use_mock_ai(self) -> bool:
        return self.ai_mock_mode or not self.gemini_api_key.get_secret_value()

    @model_validator(mode="after")
    def _no_accidental_mock_in_production(self) -> Self:
        if self.environment == "production" and self.use_mock_ai and not self.ai_mock_mode:
            raise ValueError("GEMINI_API_KEY is required in production unless AI_MOCK_MODE=true")
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]  # populated from the environment
