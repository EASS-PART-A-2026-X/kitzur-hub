"""Backend settings: the one place that reads the environment."""

from functools import cache

from pydantic_settings import BaseSettings, SettingsConfigDict

DEFAULT_DATABASE_URL = "sqlite:///./data/app.db"
DEFAULT_AI_SERVICE_URL = "http://localhost:8001"


class Settings(BaseSettings):
    """Service settings read from environment variables of the same name.

    Attributes:
        database_url: SQLAlchemy URL of the database (``DATABASE_URL``).
        ai_service_url: Base URL of the AI service (``AI_SERVICE_URL``).
    """

    model_config = SettingsConfigDict(frozen=True)

    database_url: str = DEFAULT_DATABASE_URL
    ai_service_url: str = DEFAULT_AI_SERVICE_URL


@cache
def get_settings() -> Settings:
    """Return the settings, read from the environment once per process.

    Returns:
        The cached settings.
    """
    return Settings()
