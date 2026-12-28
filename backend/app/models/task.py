"""Task table and schemas."""

from enum import StrEnum
from typing import ClassVar

from kitzur_contracts.enums import TaskKind
from kitzur_contracts.limits import GROUNDING_QUOTE_MAX, TASK_TITLE_MAX, TASK_WEIGHT_PCT_MAX
from pydantic import FiniteFloat, NaiveDatetime
from sqlmodel import Field, SQLModel

from app.models.common import STRICT, DemoFlag, UpdateSchema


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


class TaskBase(SQLModel):
    """Fields shared by every task schema.

    ``due_at`` is a wall-clock Israel time without a timezone (``NaiveDatetime``):
    the app is single-user and course deadlines are published as local times
    ("23:59 Israel time"). Input with a UTC offset is rejected rather than guessed.
    """

    title: str = Field(min_length=1, max_length=TASK_TITLE_MAX)
    kind: TaskKind = TaskKind.OTHER
    due_at: NaiveDatetime | None = None
    weight_pct: int | None = Field(default=None, ge=0, le=TASK_WEIGHT_PCT_MAX)
    status: TaskStatus = TaskStatus.TODO


class Task(TaskBase, DemoFlag, table=True):
    """Something the student has to do for a course."""

    id: int | None = Field(default=None, primary_key=True)
    course_id: int = Field(foreign_key="course.id", index=True, ondelete="CASCADE")
    origin: TaskOrigin = TaskOrigin.MANUAL
    lecture_id: int | None = Field(
        default=None, foreign_key="lecture.id", index=True, ondelete="SET NULL"
    )
    segment_index: int | None = Field(default=None, ge=0)
    start_sec: FiniteFloat | None = Field(default=None, ge=0)
    quote: str | None = Field(default=None, max_length=GROUNDING_QUOTE_MAX)
    edited: bool = Field(default=False)


class TaskCreate(TaskBase):
    """POST /courses/{id}/tasks body. Origin is set by the server, not the client."""

    model_config = STRICT


class LectureTaskRestore(TaskBase):
    """POST /lectures/{id}/tasks body: a removed lecture task the student wants back."""

    model_config = STRICT

    segment_index: int | None = Field(default=None, ge=0)
    quote: str | None = Field(default=None, max_length=GROUNDING_QUOTE_MAX)


class TaskUpdate(UpdateSchema):
    """PATCH /tasks/{id} body."""

    NOT_NULL: ClassVar[frozenset[str]] = frozenset({"title", "kind", "status"})

    title: str | None = Field(default=None, min_length=1, max_length=TASK_TITLE_MAX)
    kind: TaskKind | None = None
    due_at: NaiveDatetime | None = None
    weight_pct: int | None = Field(default=None, ge=0, le=TASK_WEIGHT_PCT_MAX)
    status: TaskStatus | None = None


class TaskPublic(TaskBase):
    """Task as returned by the API."""

    id: int
    course_id: int
    origin: TaskOrigin
    lecture_id: int | None = None
    segment_index: int | None = None
    start_sec: FiniteFloat | None = None
    quote: str | None = None
