"""Queue settings and clock."""

from collections.abc import Callable
from datetime import UTC, datetime

from pydantic_settings import BaseSettings, SettingsConfigDict

from app.models.job import JobStatus

Clock = Callable[[], datetime]


FINISHED = (JobStatus.DONE, JobStatus.FAILED)


def utcnow() -> datetime:
    """Return the current timezone-aware UTC instant."""
    return datetime.now(UTC)


class QueueSettings(BaseSettings):
    """Configuration for the job queue and worker pool, read from ``JOB_<FIELD>`` variables."""

    model_config = SettingsConfigDict(env_prefix="JOB_", frozen=True)

    workers: int = 2
    queue_max: int = 20
    lease_seconds: int = 60
    max_attempts: int = 3
    poll_seconds: float = 1.0
    recover_on_startup: bool = True
