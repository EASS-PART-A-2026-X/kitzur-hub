"""Errors the queue raises, and which database errors are worth another try."""

import sqlite3
from typing import TYPE_CHECKING

from sqlalchemy.exc import OperationalError
from sqlalchemy.exc import TimeoutError as PoolTimeoutError

from app.models.job import JobKind

if TYPE_CHECKING:
    from app.queue.throttle import RateLimitProblem

# The low byte of an extended SQLite result code is its primary code (BUSY, LOCKED, ...).
SQLITE_PRIMARY_CODE_MASK = 0xFF
LOCK_CODES = (sqlite3.SQLITE_BUSY, sqlite3.SQLITE_LOCKED)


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


def is_database_busy(error: Exception) -> bool:
    """Tell a database that was only busy from one that is broken.

    Args:
        error: Any exception raised by a database call.

    Returns:
        True for a pool timeout or an SQLite lock, which pass on their own. False for
        everything else, such as a missing table or a full disk.
    """
    if isinstance(error, PoolTimeoutError):
        return True
    if not isinstance(error, OperationalError) or not isinstance(error.orig, sqlite3.Error):
        return False
    return error.orig.sqlite_errorcode & SQLITE_PRIMARY_CODE_MASK in LOCK_CODES
