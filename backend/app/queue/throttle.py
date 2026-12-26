"""Server-wide sliding-window limits on how many AI jobs may be queued.

Developer note: every accepted job leaves a ``JobUsage`` row, so the limits survive restarts, and
deleting a course (which deletes its jobs) does not give back quota that was already spent.
``enqueue`` checks and records under one write lock, so two requests cannot both take the last
slot.
"""

import math
from dataclasses import dataclass
from datetime import datetime, timedelta
from enum import StrEnum

from pydantic import BaseModel
from sqlalchemy import delete, func
from sqlmodel import Session, col, select

from app import messages
from app.models.job import JobKind, JobUsage
from app.queue.errors import RateLimitExceeded
from app.queue.settings import QueueSettings


class RateLimitScope(StrEnum):
    """Which limit a request ran into."""

    AI_CALLS = "ai_calls"
    LECTURE_SUMMARIES = "lecture_summaries"


class RateLimitCode(StrEnum):
    """Machine-readable code of a 429 caused by a rate limit."""

    RESOURCE_EXHAUSTED = "resource_exhausted"


class RateLimitProblem(BaseModel):
    """429 detail when an hourly limit is used up."""

    code: RateLimitCode = RateLimitCode.RESOURCE_EXHAUSTED
    scope: RateLimitScope
    limit: int
    window_seconds: int
    retry_after_seconds: int
    message: str


class RateLimitBody(BaseModel):
    """429 body when an hourly limit is used up."""

    detail: RateLimitProblem


@dataclass(frozen=True)
class _Limit:
    """One sliding-window limit.

    Attributes:
        limit: Most jobs allowed in one window.
        scope: Which limit this is, for the 429 detail.
        message_template: Message with a ``{limit}`` field.
        kind_filter: Count only this kind, or every kind when None.
    """

    limit: int
    scope: RateLimitScope
    message_template: str
    kind_filter: JobKind | None


def check_rate_limit(
    session: Session, kind: JobKind, now: datetime, settings: QueueSettings
) -> None:
    """Refuse a new job of ``kind`` when a limit for the last window is used up.

    Args:
        session: Open session holding the queue's write lock.
        kind: Kind of the job about to be queued.
        now: The enqueue instant.
        settings: Queue configuration with the limits.

    Raises:
        RateLimitExceeded: If the lecture summary or the overall AI call limit is reached.
    """
    window_seconds = settings.rate_limit_window_seconds
    if kind == JobKind.ANALYZE_LECTURE:
        summaries = _Limit(
            settings.summaries_per_window,
            RateLimitScope.LECTURE_SUMMARIES,
            messages.RATE_LIMIT_SUMMARIES,
            JobKind.ANALYZE_LECTURE,
        )
        _enforce(session, summaries, now, window_seconds)
    ai_calls = _Limit(
        settings.ai_calls_per_window, RateLimitScope.AI_CALLS, messages.RATE_LIMIT_AI_CALLS, None
    )
    _enforce(session, ai_calls, now, window_seconds)


def record_usage(session: Session, kind: JobKind, now: datetime, settings: QueueSettings) -> None:
    """Count an accepted job, and drop the rows that already left the window.

    Args:
        session: Open session holding the queue's write lock; the caller commits.
        kind: Kind of the accepted job.
        now: The enqueue instant.
        settings: Queue configuration with the window length.
    """
    window = timedelta(seconds=settings.rate_limit_window_seconds)
    session.exec(delete(JobUsage).where(col(JobUsage.created_at) <= now - window))
    session.add(JobUsage(kind=kind, created_at=now))


def _enforce(session: Session, rule: _Limit, now: datetime, window_seconds: int) -> None:
    """Raise when ``rule.limit`` matching jobs were queued in the last window.

    Args:
        session: Open session.
        rule: The limit to check.
        now: The enqueue instant.
        window_seconds: Length of the sliding window.

    Raises:
        RateLimitExceeded: If the window already holds ``rule.limit`` jobs.
    """
    window = timedelta(seconds=window_seconds)
    # Exclusive cutoff: a job leaves the window exactly ``Retry-After`` seconds later.
    conditions = [col(JobUsage.created_at) > now - window]
    if rule.kind_filter is not None:
        conditions.append(col(JobUsage.kind) == rule.kind_filter)
    count, oldest = session.exec(
        select(func.count(col(JobUsage.id)), func.min(JobUsage.created_at)).where(*conditions)
    ).one()
    if count < rule.limit:
        return
    retry_after = window_seconds
    if oldest is not None:
        remaining = math.ceil((oldest + window - now).total_seconds())
        retry_after = max(1, min(window_seconds, remaining))
    reset_at = int((now + timedelta(seconds=retry_after)).timestamp())
    problem = RateLimitProblem(
        scope=rule.scope,
        limit=rule.limit,
        window_seconds=window_seconds,
        retry_after_seconds=retry_after,
        message=rule.message_template.format(limit=rule.limit),
    )
    raise RateLimitExceeded(problem=problem, reset_at=reset_at)
