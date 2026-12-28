"""Background job tables and schemas (AI work with stored progress events)."""

from datetime import UTC, datetime
from enum import StrEnum
from typing import Self

from kitzur_contracts.limits import QUESTION_MAX
from pydantic import FiniteFloat
from sqlalchemy import JSON, Column, Index, UniqueConstraint
from sqlmodel import AutoString, Field, SQLModel

from app.events import JobEventData, JobEventType
from app.models.common import STRICT, JsonObject, RowId, UTCDateTime

# Longest JobEventType value plus room to grow without a migration.
EVENT_TYPE_LENGTH = 40
# Longest JobKind value plus room to grow without a migration.
JOB_KIND_LENGTH = 40


class JobKind(StrEnum):
    """What a job runs."""

    GENERAL_ANSWER = "general_answer"
    ASK_LECTURE = "ask_lecture"
    EXTRACT_TEMPLATE = "extract_template"
    GENERATE_MOCK_EXAM = "generate_mock_exam"
    ANALYZE_LECTURE = "analyze_lecture"
    GENERATE_PRACTICE = "generate_practice"


class JobStatus(StrEnum):
    """Lifecycle of a job: queued, then running, then done or failed."""

    QUEUED = "queued"
    RUNNING = "running"
    DONE = "done"
    FAILED = "failed"


class Job(SQLModel, table=True):
    """One background run. Its progress lives in ``JobEvent`` rows."""

    __table_args__ = (Index("ix_job_status_available", "status", "available_at", "id"),)

    id: int | None = Field(default=None, primary_key=True)
    # Stored as the enum value, like ``JobEvent.type``, so a new kind needs no migration.
    kind: JobKind = Field(sa_type=AutoString(length=JOB_KIND_LENGTH))
    status: JobStatus = JobStatus.QUEUED
    course_id: int | None = Field(
        default=None, foreign_key="course.id", index=True, ondelete="CASCADE"
    )
    attempt: int = 0
    worker: str | None = None
    lease_until: datetime | None = Field(default=None, sa_type=UTCDateTime)
    available_at: datetime = Field(default_factory=lambda: datetime.now(UTC), sa_type=UTCDateTime)
    started_at: datetime | None = Field(default=None, sa_type=UTCDateTime)
    input: JsonObject = Field(sa_column=Column(JSON, nullable=False))
    result: JsonObject | None = Field(default=None, sa_column=Column(JSON))
    error: str | None = None
    created_at: datetime = Field(sa_type=UTCDateTime)
    finished_at: datetime | None = Field(default=None, sa_type=UTCDateTime)


class JobUsage(SQLModel, table=True):
    """One accepted AI job, counted by the hourly limits even after its course is deleted."""

    __tablename__ = "job_usage"

    id: int | None = Field(default=None, primary_key=True)
    kind: JobKind = Field(sa_type=AutoString(length=JOB_KIND_LENGTH))
    created_at: datetime = Field(sa_type=UTCDateTime)


class JobEvent(SQLModel, table=True):
    """One step of a job, written where the work happens. Rows are never updated.

    ``seq`` numbers the events of one job from 1 and doubles as the SSE event id.
    ``data`` holds the measured facts of the step (for example ``{"chars": 3120}``).
    """

    __table_args__ = (UniqueConstraint("job_id", "seq"),)

    id: int | None = Field(default=None, primary_key=True)
    job_id: int = Field(foreign_key="job.id", index=True, ondelete="CASCADE")
    seq: int = Field(ge=1)
    # Stored as the enum value (not SQLModel's default enum name), so rows read as plain text.
    type: JobEventType = Field(sa_type=AutoString(length=EVENT_TYPE_LENGTH))
    data: JsonObject = Field(sa_column=Column(JSON, nullable=False))
    at: datetime = Field(sa_type=UTCDateTime)


class GeneralAnswerCreate(SQLModel):
    """POST /jobs/general-answer body."""

    model_config = STRICT

    question: str = Field(min_length=1, max_length=QUESTION_MAX)


class AskLectureCreate(SQLModel):
    """POST /courses/{id}/ask body: a question, optionally scoped to one lecture."""

    model_config = STRICT

    question: str = Field(min_length=1, max_length=QUESTION_MAX)
    lecture_id: RowId | None = None


class JobEventPublic(SQLModel):
    """One stored progress event, as sent over the event stream."""

    seq: int
    at: datetime
    data: JobEventData

    @classmethod
    def from_row(cls, row: JobEvent) -> Self:
        """Rebuild the typed event from a stored row.

        Args:
            row: Stored job event.

        Returns:
            The public event with its data validated against the row's type.
        """
        return cls.model_validate(
            {"seq": row.seq, "at": row.at, "data": {"type": row.type, **row.data}}
        )


class JobsHealth(SQLModel):
    """Queue and worker pool health reported by GET /health/jobs."""

    workers_alive: int
    queued: int
    running: int
    oldest_queued_seconds: FiniteFloat | None
    recovered_on_startup: int
    queue_max: int
