from app.config import get_settings
from app.models import Base
from homecare_shared.logging import configure_logging
from homecare_shared.migrations import run_migrations

settings = get_settings()
configure_logging(settings.service_name, settings.log_level)
run_migrations(Base.metadata, settings.database_url.get_secret_value(), settings.db_schema)
