"""Queue settings and clock."""

from collections.abc import Callable
from datetime import UTC, datetime

from pydantic import Field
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
    # Longer than a silent AI call can last (`ai_client.TIMEOUT`), so a hang never loses the job.
    lease_seconds: int = 90
    max_attempts: int = 3
    poll_seconds: float = 1.0
    recover_on_startup: bool = True
    # Sliding window for the AI limits below: one hour caps what abuse can cost.
    rate_limit_window_seconds: int = Field(default=3600, ge=1)
    # Most AI jobs of any kind queued per window, server-wide.
    ai_calls_per_window: int = Field(default=60, ge=1)
    # Most lecture analyses per window; each one runs several AI calls.
    summaries_per_window: int = Field(default=20, ge=1)
