"""Queue settings and clock."""

import os
from collections.abc import Callable
from dataclasses import dataclass, fields
from datetime import UTC, datetime
from typing import Any, Self

from app.models.job import JobStatus

Clock = Callable[[], datetime]


FINISHED = (JobStatus.DONE, JobStatus.FAILED)


def utcnow() -> datetime:
    """Return the current timezone-aware UTC instant."""
    return datetime.now(UTC)


@dataclass(frozen=True)
class QueueSettings:
    """Configuration for the job queue and worker pool."""

    workers: int = 2
    queue_max: int = 20
    lease_seconds: int = 60
    max_attempts: int = 3
    poll_seconds: float = 1.0
    recover_on_startup: bool = True

    @classmethod
    def from_env(cls) -> Self:
        """Load queue settings from ``JOB_*`` environment variables.

        Returns:
            Parsed settings with field defaults applied for unset variables.
        """
        # Each variable is JOB_<FIELD>, so defaults live only on the fields above.
        overrides: dict[str, Any] = {}
        for field in fields(cls):
            raw = os.environ.get(f"JOB_{field.name.upper()}")
            if raw is None:
                continue
            if isinstance(field.default, bool):
                overrides[field.name] = raw.strip().lower() in {"1", "true", "yes", "on"}
            else:
                overrides[field.name] = type(field.default)(raw)
        return cls(**overrides)
