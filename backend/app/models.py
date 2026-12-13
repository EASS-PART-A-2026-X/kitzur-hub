"""Database tables and API schemas.

Each resource follows the same pattern:
    <Name>Base    shared fields and their limits
    <Name>        the table (table=True)
    <Name>Create  request body for POST (extra fields rejected)
    <Name>Update  request body for PATCH (every field optional)
    <Name>Public  response body (always includes id)
"""

from datetime import UTC, date, datetime
from enum import StrEnum
from typing import Any, ClassVar, Self

from kitzur_contracts.enums import SpeakerRole
from pydantic import NaiveDatetime, model_validator
from sqlalchemy import JSON, Column, DateTime, Dialect, Index, TypeDecorator, UniqueConstraint
from sqlmodel import AutoString, Field, Relationship, SQLModel
from sqlmodel._compat import SQLModelConfig

from app.events import JobEventData, JobEventType

# SQLModel types model_config as SQLModelConfig, which a plain pydantic ConfigDict does not satisfy.
STRICT = SQLModelConfig(extra="forbid", str_strip_whitespace=True)


class UTCDateTime(TypeDecorator[datetime]):
    """Store timezone-aware UTC datetimes as naive UTC in SQLite and restore UTC on read."""

    impl = DateTime
    cache_ok = True

    def process_bind_param(self, value: datetime | None, dialect: Dialect) -> datetime | None:
        """Reject naive datetimes and strip tzinfo after converting to UTC."""
        if value is None:
            return None
        if value.tzinfo is None or value.utcoffset() is None:
            raise ValueError("UTCDateTime requires a timezone-aware datetime")
        return value.astimezone(UTC).replace(tzinfo=None)

    def process_result_value(self, value: datetime | None, dialect: Dialect) -> datetime | None:
        """Attach UTC tzinfo to timestamps read back from the database."""
        if value is None:
            return None
        if value.tzinfo is None or value.utcoffset() is None:
            return value.replace(tzinfo=UTC)
        return value.astimezone(UTC)


class TaskKind(StrEnum):
    """What kind of work a task represents."""

    HOMEWORK = "hw"
    EXAM = "exam"
    PROJECT = "project"
    QUIZ = "quiz"
    OTHER = "other"


class TaskStatus(StrEnum):
    """Where a task is in its lifecycle."""

    TODO = "todo"
    DOING = "doing"
    DONE = "done"


class TaskOrigin(StrEnum):
    """Who created a task: the user, or a suggestion accepted from AI output (EX3)."""

    MANUAL = "manual"
    SYLLABUS = "syllabus"
    LECTURE = "lecture"


class SourceFormat(StrEnum):
    """File format a lecture transcript was imported from."""

    KITZUR_MD = "md"
    ZOOM_JSON = "json"
    VTT = "vtt"
    TEXT = "txt"


class MaterialKind(StrEnum):
    """What a course material document is."""

    SYLLABUS = "syllabus"
    PAST_EXAM = "past_exam"


class QuestionType(StrEnum):
    """Practice question format."""

    MCQ = "mcq"
    FLASHCARD = "flashcard"


class UpdateSchema(SQLModel):
    """Base for PATCH bodies.

    Developer note: PATCH distinguishes three cases per field: absent (leave as is),
    a value (set it) and an explicit null. Explicit null is only legal for columns
    that are nullable in the table; for the rest it must be a 422, not a database
    error. Subclasses list those columns in ``NOT_NULL``.
    """

    model_config = STRICT
    NOT_NULL: ClassVar[frozenset[str]] = frozenset()

    @model_validator(mode="after")
    def reject_null_for_required(self) -> Self:
        """Reject an explicit null for a field the table requires.

        Returns:
            The validated model.

        Raises:
            ValueError: If a NOT_NULL field was sent as null.
        """
        for name in self.model_fields_set & self.NOT_NULL:
            if getattr(self, name) is None:
                raise ValueError(f"{name} cannot be null")
        return self


# Course


class CourseBase(SQLModel):
    """Fields shared by every course schema."""

    name: str = Field(min_length=1, max_length=80)
    code: str = Field(min_length=1, max_length=20)
    semester: str = Field(min_length=1, max_length=20)
    exam_date: date | None = None


class Course(CourseBase, table=True):
    """A university course. Deleting it deletes its lectures and tasks."""

    id: int | None = Field(default=None, primary_key=True)
    lectures: list["Lecture"] = Relationship(cascade_delete=True)
    tasks: list["Task"] = Relationship(cascade_delete=True)
    materials: list["Material"] = Relationship(cascade_delete=True)
    questions: list["Question"] = Relationship(cascade_delete=True)


class CourseCreate(CourseBase):
    """POST /courses body."""

    model_config = STRICT


class CourseUpdate(UpdateSchema):
    """PATCH /courses/{id} body."""

    NOT_NULL: ClassVar[frozenset[str]] = frozenset({"name", "code", "semester"})

    name: str | None = Field(default=None, min_length=1, max_length=80)
    code: str | None = Field(default=None, min_length=1, max_length=20)
    semester: str | None = Field(default=None, min_length=1, max_length=20)
    exam_date: date | None = None


class CoursePublic(CourseBase):
    """Course as returned by the API, with counts for course cards."""

    id: int
    lecture_count: int = 0
    open_task_count: int = 0
    next_due_at: NaiveDatetime | None = None


# Lecture


class Segment(SQLModel):
    """One transcript block after import: anonymized speaker plus text.

    Times are seconds from the start of the recording, which keeps them sortable
    and lets the frontend build a clickable topic map later.
    """

    model_config = STRICT

    start_sec: float = Field(ge=0)
    end_sec: float = Field(ge=0)
    speaker: SpeakerRole
    text: str = Field(min_length=1, max_length=5000)


class SegmentList(TypeDecorator[list[Segment]]):
    """A transcript stored as a JSON array and read back as validated ``Segment`` models."""

    impl = JSON
    cache_ok = True

    def process_bind_param(
        self, value: list[Segment] | None, dialect: Dialect
    ) -> list[dict[str, Any]] | None:
        """Dump segments to JSON-ready dicts before writing.

        Args:
            value: Segments to store.
            dialect: Active SQL dialect (unused).

        Returns:
            The JSON array, or None.
        """
        if value is None:
            return None
        return [segment.model_dump(mode="json") for segment in value]

    def process_result_value(
        self, value: list[dict[str, Any]] | None, dialect: Dialect
    ) -> list[Segment] | None:
        """Validate stored JSON back into segments.

        Args:
            value: Stored JSON array.
            dialect: Active SQL dialect (unused).

        Returns:
            The segments, or None.
        """
        if value is None:
            return None
        return [Segment.model_validate(item) for item in value]


class LectureBase(SQLModel):
    """Fields the user can see and edit on a lecture."""

    title: str = Field(min_length=1, max_length=200)
    held_on: date | None = None


class Lecture(LectureBase, table=True):
    """An imported lecture transcript.

    ``created_at`` is a timezone-aware UTC timestamp set by the server.
    ``sha256`` is the hash of the normalized transcript text. It is unique per
    course so re-uploading the same recording is detected instead of duplicated.
    """

    __table_args__ = (UniqueConstraint("course_id", "sha256"),)

    id: int | None = Field(default=None, primary_key=True)
    course_id: int = Field(foreign_key="course.id", index=True, ondelete="CASCADE")
    source_format: SourceFormat
    segments: list[Segment] = Field(sa_column=Column(SegmentList, nullable=False))
    duration_sec: float = Field(ge=0)
    sha256: str = Field(min_length=64, max_length=64)
    created_at: datetime


class LectureUpdate(UpdateSchema):
    """PATCH /lectures/{id} body. The transcript itself is immutable."""

    NOT_NULL: ClassVar[frozenset[str]] = frozenset({"title"})

    title: str | None = Field(default=None, min_length=1, max_length=200)
    held_on: date | None = None


class LecturePublic(LectureBase):
    """Lecture in list responses: metadata only, no transcript."""

    id: int
    course_id: int
    source_format: SourceFormat
    duration_sec: float
    segment_count: int
    created_at: datetime


class LectureDetail(LecturePublic):
    """Lecture in single-item responses: metadata plus the transcript."""

    segments: list[Segment]


# Task


class TaskBase(SQLModel):
    """Fields shared by every task schema.

    ``due_at`` is a wall-clock Israel time without a timezone (``NaiveDatetime``):
    the app is single-user and course deadlines are published as local times
    ("23:59 Israel time"). Input with a UTC offset is rejected rather than guessed.
    """

    title: str = Field(min_length=1, max_length=200)
    kind: TaskKind = TaskKind.OTHER
    due_at: NaiveDatetime | None = None
    weight_pct: int | None = Field(default=None, ge=0, le=100)
    status: TaskStatus = TaskStatus.TODO


class Task(TaskBase, table=True):
    """Something the student has to do for a course."""

    id: int | None = Field(default=None, primary_key=True)
    course_id: int = Field(foreign_key="course.id", index=True, ondelete="CASCADE")
    origin: TaskOrigin = TaskOrigin.MANUAL


class TaskCreate(TaskBase):
    """POST /courses/{id}/tasks body. Origin is set by the server, not the client."""

    model_config = STRICT


class TaskUpdate(UpdateSchema):
    """PATCH /tasks/{id} body."""

    NOT_NULL: ClassVar[frozenset[str]] = frozenset({"title", "kind", "status"})

    title: str | None = Field(default=None, min_length=1, max_length=200)
    kind: TaskKind | None = None
    due_at: NaiveDatetime | None = None
    weight_pct: int | None = Field(default=None, ge=0, le=100)
    status: TaskStatus | None = None


class TaskPublic(TaskBase):
    """Task as returned by the API."""

    id: int
    course_id: int
    origin: TaskOrigin


# Material


class MaterialBase(SQLModel):
    """Fields the user can see and edit on a material."""

    kind: MaterialKind
    filename: str = Field(min_length=1, max_length=200)


class Material(MaterialBase, table=True):
    """A syllabus or past exam, stored as extracted text (the file itself is not kept).

    ``sha256`` hashes the extracted text and is unique per course, so the same
    document uploaded twice is detected even under another file name.
    """

    __table_args__ = (UniqueConstraint("course_id", "sha256"),)

    id: int | None = Field(default=None, primary_key=True)
    course_id: int = Field(foreign_key="course.id", index=True, ondelete="CASCADE")
    text: str
    page_count: int | None = Field(default=None, ge=1)
    sha256: str = Field(min_length=64, max_length=64)
    created_at: datetime


class MaterialUpdate(UpdateSchema):
    """PATCH /materials/{id} body: fix the kind or the display name."""

    NOT_NULL: ClassVar[frozenset[str]] = frozenset({"kind", "filename"})

    kind: MaterialKind | None = None
    filename: str | None = Field(default=None, min_length=1, max_length=200)


class MaterialPublic(MaterialBase):
    """Material in list responses: metadata only."""

    id: int
    course_id: int
    page_count: int | None
    char_count: int
    created_at: datetime


class MaterialDetail(MaterialPublic):
    """Material in single-item responses, including the extracted text."""

    text: str


# Question and Attempt

MCQ_OPTIONS = 4


class QuestionBase(SQLModel):
    """Fields every question has."""

    type: QuestionType
    prompt: str = Field(min_length=1, max_length=500)
    lecture_id: int | None = None


class Question(QuestionBase, table=True):
    """A practice question: multiple choice (4 options) or a flashcard.

    ``lecture_id`` is optional because EX3 also creates course-level questions
    (for example from past exams) that belong to no single lecture.
    """

    id: int | None = Field(default=None, primary_key=True)
    course_id: int = Field(foreign_key="course.id", index=True, ondelete="CASCADE")
    lecture_id: int | None = Field(
        default=None, foreign_key="lecture.id", index=True, ondelete="CASCADE"
    )
    options: list[str] = Field(default_factory=list, sa_column=Column(JSON, nullable=False))
    correct_index: int | None = Field(default=None, ge=0, lt=MCQ_OPTIONS)
    answer: str | None = Field(default=None, max_length=1500)
    explanation: str | None = Field(default=None, max_length=1500)
    source_quote: str | None = Field(default=None, max_length=300)
    attempts: list["Attempt"] = Relationship(cascade_delete=True)


class QuestionCreate(QuestionBase):
    """POST /courses/{id}/questions body.

    Multiple choice needs exactly 4 distinct options and ``correct_index``;
    a flashcard needs ``answer`` and no options.
    """

    model_config = STRICT

    options: list[str] = Field(default_factory=list, max_length=MCQ_OPTIONS)
    correct_index: int | None = Field(default=None, ge=0, lt=MCQ_OPTIONS)
    answer: str | None = Field(default=None, min_length=1, max_length=1500)
    explanation: str | None = Field(default=None, min_length=1, max_length=1500)
    source_quote: str | None = Field(default=None, min_length=1, max_length=300)

    @model_validator(mode="after")
    def check_shape(self) -> Self:
        """Enforce the fields each question type needs.

        Returns:
            The validated model.

        Raises:
            ValueError: If the fields do not match the question type.
        """
        if self.type is QuestionType.MCQ:
            cleaned = [option.strip() for option in self.options]
            if len(cleaned) != MCQ_OPTIONS or not all(cleaned):
                raise ValueError(f"multiple choice needs exactly {MCQ_OPTIONS} non-empty options")
            if any(len(option) > 300 for option in cleaned):
                raise ValueError("options are limited to 300 characters")
            if len(set(cleaned)) != MCQ_OPTIONS:
                raise ValueError("options must be distinct")
            if self.correct_index is None:
                raise ValueError("multiple choice needs correct_index")
            self.options = cleaned
        else:
            if self.options or self.correct_index is not None:
                raise ValueError("a flashcard has no options or correct_index")
            if self.answer is None:
                raise ValueError("a flashcard needs an answer")
        return self


class QuestionPublic(QuestionBase):
    """Question as shown while practising.

    The correct option and explanation of a multiple choice question are left
    out: the server grades the attempt and reveals them in the result. A
    flashcard's answer is included because the student flips the card and
    grades themselves.
    """

    id: int
    course_id: int
    options: list[str]
    answer: str | None
    attempt_count: int = 0


class QuestionDetail(QuestionPublic):
    """Question with everything, for review and editing."""

    correct_index: int | None
    explanation: str | None
    source_quote: str | None


class Attempt(SQLModel, table=True):
    """One answer to one question."""

    id: int | None = Field(default=None, primary_key=True)
    question_id: int = Field(foreign_key="question.id", index=True, ondelete="CASCADE")
    correct: bool
    chosen_index: int | None = Field(default=None, ge=0, lt=MCQ_OPTIONS)
    answered_at: datetime


class AttemptCreate(SQLModel):
    """POST /questions/{id}/attempts body.

    Send ``chosen_index`` for multiple choice, or ``knew`` (self-graded) for a
    flashcard. The endpoint checks that the right one was sent.
    """

    model_config = STRICT

    chosen_index: int | None = Field(default=None, ge=0, lt=MCQ_OPTIONS)
    knew: bool | None = None


class AttemptResult(SQLModel):
    """Graded attempt, revealing the solution."""

    id: int
    question_id: int
    correct: bool
    correct_index: int | None
    explanation: str | None
    answer: str | None


class PracticeSummary(SQLModel):
    """Practice totals for a course."""

    questions: int
    attempted_questions: int
    attempts: int
    correct_attempts: int
    accuracy: float | None


# Job (background AI work with stored progress events)


class JobKind(StrEnum):
    """What a job runs."""

    GENERAL_ANSWER = "general_answer"
    ASK_LECTURE = "ask_lecture"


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
    kind: JobKind
    status: JobStatus = JobStatus.QUEUED
    course_id: int | None = Field(
        default=None, foreign_key="course.id", index=True, ondelete="CASCADE"
    )
    attempt: int = 0
    worker: str | None = None
    lease_until: datetime | None = Field(default=None, sa_type=UTCDateTime)
    available_at: datetime = Field(default_factory=lambda: datetime.now(UTC), sa_type=UTCDateTime)
    started_at: datetime | None = Field(default=None, sa_type=UTCDateTime)
    input: dict[str, Any] = Field(sa_column=Column(JSON, nullable=False))
    result: dict[str, Any] | None = Field(default=None, sa_column=Column(JSON))
    error: str | None = None
    created_at: datetime = Field(sa_type=UTCDateTime)
    finished_at: datetime | None = Field(default=None, sa_type=UTCDateTime)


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
    type: JobEventType = Field(sa_type=AutoString(length=40))
    data: dict[str, Any] = Field(sa_column=Column(JSON, nullable=False))
    at: datetime = Field(sa_type=UTCDateTime)


class GeneralAnswerCreate(SQLModel):
    """POST /jobs/general-answer body."""

    model_config = STRICT

    # Mirrors QUESTION_MAX in the AI service contract.
    question: str = Field(min_length=1, max_length=500)


class AskLectureCreate(SQLModel):
    """POST /courses/{id}/ask body: a question, optionally scoped to one lecture."""

    model_config = STRICT

    # Mirrors QUESTION_MAX in the AI service contract.
    question: str = Field(min_length=1, max_length=500)
    lecture_id: int | None = Field(default=None, ge=1)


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
    oldest_queued_seconds: float | None
