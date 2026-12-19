"""Errors the queue raises."""

from typing import TYPE_CHECKING

from app.models.job import JobKind

if TYPE_CHECKING:
    from app.queue.throttle import RateLimitProblem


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


class RateLimitExceeded(Exception):
    """Raised when ``enqueue`` would go over an hourly AI limit."""

    def __init__(self, *, problem: RateLimitProblem, reset_at: int) -> None:
        """Record which limit was reached and when a slot frees up.

        Args:
            problem: The 429 detail.
            reset_at: Unix time when the oldest counted job leaves the window.
        """
        super().__init__(problem.message)
        self.problem = problem
        self.reset_at = reset_at


class LeaseLost(Exception):
    """Raised when a worker's lease was expired, reclaimed, or otherwise replaced."""
