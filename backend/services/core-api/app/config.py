from functools import lru_cache

from homecare_shared.settings import ServiceSettings


class Settings(ServiceSettings):
    service_name: str = "core-api"
    db_schema: str = "core"
    escrow_service_url: str


@lru_cache
def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]  # populated from the environment
