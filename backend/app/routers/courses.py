"""CRUD for courses at ``/courses``.

Root resource: a delete cascades to everything the course owns.
"""

from datetime import datetime

from fastapi import APIRouter, Response
from fastapi import status as http_status
from sqlalchemy import case, func
from sqlmodel import Session, col, select

from app.deps import (
    PAGE_SIZE_DEFAULT,
    ItemId,
    Limit,
    Offset,
    SessionDep,
    WriteSessionDep,
    get_or_404,
    refuse_demo,
)
from app.local_time import LOCAL_TZ
from app.models.course import Course, CourseCreate, CoursePublic, CourseUpdate
from app.models.lecture import Lecture
from app.models.task import Task, TaskStatus
from app.search.index import delete_course_index

router = APIRouter(prefix="/courses", tags=["courses"])


def with_counts(session: Session, courses: list[Course]) -> list[CoursePublic]:
    """Attach lecture count, open task count and next deadline to courses.

    Developer note: three grouped queries for the whole page instead of three
    per course. "Next deadline" is the earliest open task due from now on, in
    Israel wall-clock time, matching how ``Task.due_at`` is stored.

    Args:
        session: Open session.
        courses: Course rows.

    Returns:
        Public courses with their counts.
    """
    ids = [c.id for c in courses]
    # Start of today in Israel time, matching HomeWeeklyMissions so today's deadlines stay visible.
    today_start = datetime.now(LOCAL_TZ).replace(
        hour=0, minute=0, second=0, microsecond=0, tzinfo=None
    )
    lectures = dict(
        session.exec(
            select(Lecture.course_id, func.count(col(Lecture.id)))
            .where(col(Lecture.course_id).in_(ids))
            .group_by(Lecture.course_id)
        ).all()
    )
    open_tasks = (
        select(Task).where(col(Task.course_id).in_(ids), Task.status != TaskStatus.DONE).subquery()
    )
    stats = {
        course_id: (count, due)
        for course_id, count, due in session.exec(
            select(
                open_tasks.c.course_id,
                func.count(open_tasks.c.id),
                func.min(case((open_tasks.c.due_at >= today_start, open_tasks.c.due_at))),
            ).group_by(open_tasks.c.course_id)
        ).all()
    }
    return [
        CoursePublic.model_validate(
            course,
            update={
                "lecture_count": lectures.get(course.id, 0),
                "open_task_count": stats.get(course.id, (0, None))[0],
                "next_due_at": stats.get(course.id, (0, None))[1],
            },
        )
        for course in courses
    ]


@router.get("", response_model=list[CoursePublic])
def list_courses(
    session: SessionDep, limit: Limit = PAGE_SIZE_DEFAULT, offset: Offset = 0
) -> list[CoursePublic]:
    """List courses ordered by id."""
    courses = list(session.exec(select(Course).order_by(Course.id).offset(offset).limit(limit)))
    return with_counts(session, courses)


@router.post("", response_model=CoursePublic, status_code=http_status.HTTP_201_CREATED)
def create_course(body: CourseCreate, session: SessionDep) -> Course:
    """Create a course."""
    course = Course.model_validate(body)

    session.add(course)
    session.commit()
    session.refresh(course)

    return course


@router.get("/{course_id}", response_model=CoursePublic)
def read_course(course_id: ItemId, session: SessionDep) -> CoursePublic:
    """Return one course."""
    return with_counts(session, [get_or_404(session, Course, course_id)])[0]


@router.patch("/{course_id}", response_model=CoursePublic)
def update_course(course_id: ItemId, body: CourseUpdate, session: WriteSessionDep) -> CoursePublic:
    """Apply only the fields present in the body."""
    course = get_or_404(session, Course, course_id)

    # exclude_unset: omitted PATCH keys stay unchanged; explicit null rules are on CourseUpdate.
    course.sqlmodel_update(body.model_dump(exclude_unset=True))

    session.commit()
    session.refresh(course)

    return with_counts(session, [course])[0]


@router.delete(
    "/{course_id}",
    status_code=http_status.HTTP_204_NO_CONTENT,
    responses={http_status.HTTP_403_FORBIDDEN: {}},
)
def delete_course(course_id: ItemId, session: WriteSessionDep) -> Response:
    """Delete a course with everything it owns, and its search index rows.

    Raises:
        HTTPException: 403 for a seeded demo course, 404 for an unknown one.
    """
    course = get_or_404(session, Course, course_id)
    refuse_demo(course)
    session.delete(course)
    delete_course_index(session, course_id)
    session.commit()

    return Response(status_code=http_status.HTTP_204_NO_CONTENT)
