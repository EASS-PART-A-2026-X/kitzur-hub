"""The calendar: every dated task and course exam, optionally for one course."""

from datetime import datetime, time

from fastapi import APIRouter
from fastapi import status as http_status
from sqlmodel import Session, col, select

from app.deps import ItemIdQuery, SessionDep, get_or_404
from app.models.calendar import CalendarItem, CalendarItemKind
from app.models.course import Course
from app.models.task import Task

router = APIRouter(tags=["calendar"])

TASK_ITEM_ID = "task-{id}"
EXAM_ITEM_ID = "exam-{id}"


def _task_items(session: Session, course_id: int | None) -> list[CalendarItem]:
    """Return a calendar item for every task with a deadline."""
    query = select(Task, Course).join(Course).where(col(Task.due_at).is_not(None))
    if course_id is not None:
        query = query.where(Task.course_id == course_id)
    return [
        CalendarItem(
            id=TASK_ITEM_ID.format(id=task.id),
            kind=CalendarItemKind.TASK,
            course_id=task.course_id,
            course_name=course.name,
            course_code=course.code,
            title=task.title,
            date=task.due_at.date(),
            due_at=task.due_at,
            task_id=task.id,
            task_kind=task.kind,
            task_status=task.status,
            weight_pct=task.weight_pct,
        )
        for task, course in session.exec(query)
        if task.due_at is not None and course.id is not None
    ]


def _exam_items(session: Session, course_id: int | None) -> list[CalendarItem]:
    """Return a calendar item for every course with an exam date."""
    query = select(Course).where(col(Course.exam_date).is_not(None))
    if course_id is not None:
        query = query.where(Course.id == course_id)
    return [
        CalendarItem(
            id=EXAM_ITEM_ID.format(id=course.id),
            kind=CalendarItemKind.EXAM,
            course_id=course.id,
            course_name=course.name,
            course_code=course.code,
            title=course.name,
            date=course.exam_date,
        )
        for course in session.exec(query)
        if course.exam_date is not None and course.id is not None
    ]


def _sort_key(item: CalendarItem) -> tuple[datetime, str]:
    """Order by day, then deadline time; an exam (no time) opens its day, ties by id."""
    return (item.due_at or datetime.combine(item.date, time.min), item.id)


@router.get(
    "/calendar",
    response_model=list[CalendarItem],
    responses={http_status.HTTP_404_NOT_FOUND: {}},
)
def list_calendar(session: SessionDep, course_id: ItemIdQuery = None) -> list[CalendarItem]:
    """List dated tasks and exam dates, earliest first.

    Args:
        session: Open session.
        course_id: Only this course's items; None for every course.

    Returns:
        Task deadlines and course exams sorted by date and deadline time.

    Raises:
        HTTPException: 404 when ``course_id`` names no course.
    """
    if course_id is not None:
        get_or_404(session, Course, course_id)
    items = _task_items(session, course_id) + _exam_items(session, course_id)
    return sorted(items, key=_sort_key)
