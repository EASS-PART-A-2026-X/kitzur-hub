"""Tasks: nested list/create on a course, single-resource routes at ``/tasks/{id}``.

List accepts optional ``status`` and sorts by due date (undated last).
POST on a course always sets manual origin; POST on a lecture puts back a task found in it.
"""

from fastapi import APIRouter, HTTPException, Response
from fastapi import status as http_status
from sqlmodel import col, select

from app import messages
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
from app.models.course import Course
from app.models.lecture import Lecture
from app.models.task import (
    LectureTaskRestore,
    Task,
    TaskCreate,
    TaskOrigin,
    TaskPublic,
    TaskStatus,
    TaskUpdate,
)

router = APIRouter(tags=["tasks"])

# Content edits mark a task as student-edited so lecture re-analysis preserves it even while todo.
EDITED_TASK_FIELDS = frozenset({"title", "kind", "due_at", "weight_pct"})


@router.get("/courses/{course_id}/tasks", response_model=list[TaskPublic])
def list_tasks(
    course_id: ItemId,
    session: SessionDep,
    status: TaskStatus | None = None,
    limit: Limit = PAGE_SIZE_DEFAULT,
    offset: Offset = 0,
) -> list[Task]:
    """List a course's tasks, ordered by earliest deadline first, undated tasks last."""
    get_or_404(session, Course, course_id)

    query = select(Task).where(Task.course_id == course_id)
    if status is not None:
        query = query.where(Task.status == status)

    # NULL due_at sorts after real deadlines (same pattern as lecture held_on).
    query = query.order_by(col(Task.due_at).is_(None), col(Task.due_at), col(Task.id))

    return list(session.exec(query.offset(offset).limit(limit)))


# CRUD


@router.post(
    "/courses/{course_id}/tasks",
    response_model=TaskPublic,
    status_code=http_status.HTTP_201_CREATED,
)
def create_task(course_id: ItemId, body: TaskCreate, session: WriteSessionDep) -> Task:
    """Create a manual task in a course."""
    get_or_404(session, Course, course_id)

    # origin defaults to MANUAL on the table; clients cannot set syllabus/lecture via POST.
    task = Task.model_validate(body, update={"course_id": course_id})

    session.add(task)
    session.commit()
    session.refresh(task)

    return task


@router.post(
    "/lectures/{lecture_id}/tasks",
    response_model=TaskPublic,
    status_code=http_status.HTTP_201_CREATED,
    responses={http_status.HTTP_422_UNPROCESSABLE_CONTENT: {}},
)
def restore_lecture_task(
    lecture_id: ItemId, body: LectureTaskRestore, session: WriteSessionDep
) -> Task:
    """Put back a task found in a lecture after the student removed it and pressed undo.

    Raises:
        HTTPException: 404 unknown lecture, 422 a segment the transcript does not have.
    """
    lecture = get_or_404(session, Lecture, lecture_id)
    index = body.segment_index
    if index is not None and index >= len(lecture.segments):
        raise HTTPException(
            http_status.HTTP_422_UNPROCESSABLE_CONTENT,
            messages.SEGMENT_NOT_IN_LECTURE.format(segment_index=index, lecture_id=lecture_id),
        )
    task = Task.model_validate(
        body,
        update={
            "course_id": lecture.course_id,
            "lecture_id": lecture_id,
            "origin": TaskOrigin.LECTURE,
            "start_sec": None if index is None else lecture.segments[index].start_sec,
        },
    )

    session.add(task)
    session.commit()
    session.refresh(task)

    return task


@router.get("/tasks/{task_id}", response_model=TaskPublic)
def read_task(task_id: ItemId, session: SessionDep) -> Task:
    """Return one task."""
    return get_or_404(session, Task, task_id)


@router.patch("/tasks/{task_id}", response_model=TaskPublic)
def update_task(task_id: ItemId, body: TaskUpdate, session: WriteSessionDep) -> Task:
    """Apply only the fields present in the body."""
    task = get_or_404(session, Task, task_id)
    updates = body.model_dump(exclude_unset=True)
    task.sqlmodel_update(updates)
    if updates.keys() & EDITED_TASK_FIELDS:
        task.edited = True

    session.commit()
    session.refresh(task)

    return task


@router.delete(
    "/tasks/{task_id}",
    status_code=http_status.HTTP_204_NO_CONTENT,
    responses={http_status.HTTP_403_FORBIDDEN: {}},
)
def delete_task(task_id: ItemId, session: WriteSessionDep) -> Response:
    """Delete a task."""
    task = get_or_404(session, Task, task_id)
    refuse_demo(task)
    session.delete(task)
    session.commit()

    return Response(status_code=http_status.HTTP_204_NO_CONTENT)
