"""Course table and schemas."""

from datetime import date
from typing import TYPE_CHECKING, ClassVar

from pydantic import NaiveDatetime
from sqlmodel import Field, Relationship, SQLModel

from app.models.common import STRICT, UpdateSchema

if TYPE_CHECKING:
    from app.models.lecture import Lecture
    from app.models.material import Material
    from app.models.question import Question
    from app.models.task import Task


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
