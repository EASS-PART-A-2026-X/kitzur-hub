"""Calendar items: dated tasks and course exam dates across every course, read-only."""

from datetime import date
from enum import StrEnum

from kitzur_contracts.enums import TaskKind
from pydantic import NaiveDatetime
from sqlmodel import SQLModel

from app.models.task import TaskStatus


class CalendarItemKind(StrEnum):
    """What a calendar item marks: a task deadline or a course exam."""

    TASK = "task"
    EXAM = "exam"


class CalendarItem(SQLModel):
    """One dated entry on the calendar.

    The title is the stored value (the task title, or the course name for an exam); the
    frontend labels exams by ``kind``.

    Attributes:
        id: Stable key, unique across kinds (``task-3``, ``exam-1``).
        kind: Task deadline or course exam.
        course_id: The course it belongs to.
        course_name: The course's name.
        course_code: The course's code.
        title: The task title, or the course name for an exam.
        date: The calendar day.
        due_at: The task's wall-clock deadline; None for an exam.
        task_id: The task, for task items.
        task_kind: The task's kind, for task items.
        task_status: The task's status, for task items.
        weight_pct: The task's grade weight, when known.
    """

    id: str
    kind: CalendarItemKind
    course_id: int
    course_name: str
    course_code: str
    title: str
    date: date
    due_at: NaiveDatetime | None = None
    task_id: int | None = None
    task_kind: TaskKind | None = None
    task_status: TaskStatus | None = None
    weight_pct: int | None = None
