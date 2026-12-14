"""Backend settings: the one place that reads the environment."""

import tomllib
from functools import cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

# SQLAlchemy's dialect name for SQLite, the URL prefix of a SQLite file, and the in-memory path.
SQLITE_DIALECT = "sqlite"
SQLITE_FILE_PREFIX = "sqlite:///"
SQLITE_MEMORY = ":memory:"
DEFAULT_DATABASE_URL = f"{SQLITE_FILE_PREFIX}./data/app.db"
DEFAULT_AI_SERVICE_URL = "http://localhost:8001"


# The service version lives once, in pyproject.toml; the package is not installed, so it is read
# from the file (the Docker image copies it next to app/).
PYPROJECT = Path(__file__).resolve().parents[1] / "pyproject.toml"
APP_VERSION: str = tomllib.loads(PYPROJECT.read_text())["project"]["version"]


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
