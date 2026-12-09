from functools import lru_cache

from homecare_shared.settings import ServiceSettings


class Settings(ServiceSettings):
    service_name: str = "escrow-service"
    db_schema: str = "escrow"
    core_api_url: str


@lru_cache
def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]  # populated from the environment
