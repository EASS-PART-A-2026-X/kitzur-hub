"""Task table and schemas."""

from enum import StrEnum
from typing import ClassVar

from pydantic import NaiveDatetime
from sqlmodel import Field, SQLModel

from app.models.common import STRICT, UpdateSchema

# Title limit, shared by Base and Update.
TITLE_MAX = 200
# A grade weight is a percentage of the final grade.
WEIGHT_PCT_MAX = 100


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


class TaskBase(SQLModel):
    """Fields shared by every task schema.

    ``due_at`` is a wall-clock Israel time without a timezone (``NaiveDatetime``):
    the app is single-user and course deadlines are published as local times
    ("23:59 Israel time"). Input with a UTC offset is rejected rather than guessed.
    """

    title: str = Field(min_length=1, max_length=TITLE_MAX)
    kind: TaskKind = TaskKind.OTHER
    due_at: NaiveDatetime | None = None
    weight_pct: int | None = Field(default=None, ge=0, le=WEIGHT_PCT_MAX)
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

    title: str | None = Field(default=None, min_length=1, max_length=TITLE_MAX)
    kind: TaskKind | None = None
    due_at: NaiveDatetime | None = None
    weight_pct: int | None = Field(default=None, ge=0, le=WEIGHT_PCT_MAX)
    status: TaskStatus | None = None


class TaskPublic(TaskBase):
    """Task as returned by the API."""

    id: int
    course_id: int
    origin: TaskOrigin
