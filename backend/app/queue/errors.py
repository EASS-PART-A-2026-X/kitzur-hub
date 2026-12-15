"""Errors the queue raises."""

from app.models.job import JobKind


class QueueFull(Exception):
    """Raised when ``enqueue`` exceeds ``QueueSettings.queue_max``."""


class JobActive(Exception):
    """Raised when ``enqueue`` is asked for one active job per course and one already exists."""

    def __init__(self, message: str, kind: JobKind) -> None:
        """Record which kind of job is already active.

        Args:
            message: Internal log message.
            kind: The job kind the course already has active; picks the 409 text.
        """
        super().__init__(message)
        self.kind = kind


class LeaseLost(Exception):
    """Raised when a worker's lease was expired, reclaimed, or otherwise replaced."""
