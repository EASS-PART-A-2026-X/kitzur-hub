"""Backend settings read from the environment (``JOB_*`` variables: ``app.queue.settings``)."""

import tomllib
from functools import cache
from pathlib import Path

from kitzur_contracts.limits import ROW_ID_MAX
from pydantic_settings import BaseSettings, SettingsConfigDict

# SQLAlchemy's dialect name for SQLite, the URL prefix of a SQLite file, and the in-memory path.
SQLITE_DIALECT = "sqlite"
SQLITE_FILE_PREFIX = "sqlite:///"
SQLITE_MEMORY = ":memory:"
# SQLite stores an integer in at most 8 bytes, and binding a larger Python int raises
# OverflowError (a 500), so ids and offsets stop at the largest signed 64-bit integer.
SQLITE_INT_MAX = ROW_ID_MAX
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
        allow_ai_mode_switch: Whether ``PUT /ai/mode`` may change the runtime AI mode
            (``ALLOW_AI_MODE_SWITCH``; set false on shared public hosts).
    """

    model_config = SettingsConfigDict(frozen=True)

    database_url: str = DEFAULT_DATABASE_URL
    ai_service_url: str = DEFAULT_AI_SERVICE_URL
    allow_ai_mode_switch: bool = True


@cache
def get_settings() -> Settings:
    """Return the settings, read from the environment once per process.

    Returns:
        The cached settings.
    """
    return Settings()
