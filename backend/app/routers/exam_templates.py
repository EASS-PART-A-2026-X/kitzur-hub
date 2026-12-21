"""A course's exam template: read, save, confirm, extract from past exams, delete."""

from fastapi import APIRouter, HTTPException, Response
from fastapi import status as http_status
from sqlalchemy import func
from sqlmodel import Session, select

from app import messages
from app.deps import ItemId, RequireAI, SessionDep, get_or_404
from app.job_payloads import ExtractTemplateInput, JobPublic, job_public
from app.models.course import Course
from app.models.exam_template import (
    ExamTemplate,
    ExamTemplatePublic,
    ExamTemplatePut,
    ExamTemplateState,
    to_public,
)
from app.models.job import JobKind
from app.models.material import Material, MaterialKind
from app.queue.enqueue import JobRequest, enqueue
from app.queue.throttle import RateLimitBody
from app.state import ClockDep, EngineDep, QueueSettingsDep, WorkersDep

router = APIRouter(prefix="/courses/{course_id}/exam-template", tags=["exam templates"])


def past_exam_count(session: Session, course_id: int) -> int:
    """Count a course's past exam materials.

    Args:
        session: Open session.
        course_id: Course to count in.

    Returns:
        The number of past exams.
    """
    query = select(func.count()).where(
        Material.course_id == course_id, Material.kind == MaterialKind.PAST_EXAM
    )
    return session.exec(query).one()


def find_template(session: Session, course_id: int) -> ExamTemplate | None:
    """Return a course's template, if it has one."""
    return session.exec(select(ExamTemplate).where(ExamTemplate.course_id == course_id)).first()


def template_or_404(session: Session, course_id: int) -> ExamTemplate:
    """Return a course's template or raise 404.

    Raises:
        HTTPException: 404 unknown course or a course without a template.
    """
    get_or_404(session, Course, course_id)
    row = find_template(session, course_id)
    if row is None:
        raise HTTPException(
            http_status.HTTP_404_NOT_FOUND, messages.TEMPLATE_NOT_FOUND.format(course_id=course_id)
        )
    return row


@router.get("", response_model=ExamTemplateState)
def read_template(course_id: ItemId, session: SessionDep) -> ExamTemplateState:
    """Return the course's template (or null) and its past exam count, in one 200 answer."""
    get_or_404(session, Course, course_id)
    row = find_template(session, course_id)
    return ExamTemplateState(
        template=None if row is None else to_public(row),
        past_exam_count=past_exam_count(session, course_id),
    )


@router.put(
    "",
    response_model=ExamTemplatePublic,
    responses={http_status.HTTP_404_NOT_FOUND: {}, http_status.HTTP_422_UNPROCESSABLE_CONTENT: {}},
)
def save_template(
    course_id: ItemId, body: ExamTemplatePut, session: SessionDep, clock: ClockDep
) -> ExamTemplatePublic:
    """Create or replace the course's template.

    An edit leaves the template unconfirmed unless ``confirm`` is true. Replacing keeps the
    ids of the past exams an earlier extraction read.
    """
    get_or_404(session, Course, course_id)
    now = clock()
    row = find_template(session, course_id) or ExamTemplate(
        course_id=course_id, spec=body.spec, updated_at=now
    )
    row.spec = body.spec
    row.confirmed = body.confirm
    row.confirmed_at = now if body.confirm else None
    row.updated_at = now
    session.add(row)
    session.commit()
    session.refresh(row)
    return to_public(row)


@router.post(
    "/confirm", response_model=ExamTemplatePublic, responses={http_status.HTTP_404_NOT_FOUND: {}}
)
def confirm_template(course_id: ItemId, session: SessionDep, clock: ClockDep) -> ExamTemplatePublic:
    """Mark the course's template as reviewed, so mock exams can be generated from it."""
    row = template_or_404(session, course_id)
    now = clock()
    row.confirmed = True
    row.confirmed_at = now
    row.updated_at = now
    session.commit()
    session.refresh(row)
    return to_public(row)


@router.post(
    "/extract",
    status_code=http_status.HTTP_202_ACCEPTED,
    response_model=JobPublic,
    responses={
        http_status.HTTP_404_NOT_FOUND: {},
        http_status.HTTP_409_CONFLICT: {},
        http_status.HTTP_422_UNPROCESSABLE_CONTENT: {},
        http_status.HTTP_429_TOO_MANY_REQUESTS: {"model": RateLimitBody},
        http_status.HTTP_503_SERVICE_UNAVAILABLE: {},
    },
)
def extract_template(
    course_id: ItemId,
    session: SessionDep,
    require_ai: RequireAI,
    engine: EngineDep,
    queue_settings: QueueSettingsDep,
    clock: ClockDep,
    workers: WorkersDep,
) -> JobPublic:
    """Enqueue a job that extracts the template from the course's past exams.

    Args:
        course_id: Course to extract for.
        session: Open session.
        require_ai: Raises ``AIServiceUnavailable`` (503) when the AI service is down.
        engine: The app's database engine.
        queue_settings: The app's queue settings.
        clock: The app's clock.
        workers: The app's worker pool, woken after the enqueue.

    Returns:
        The queued job; follow it at ``/jobs/{id}/events``.

    Raises:
        HTTPException: 404 unknown course, 422 no past exam to read.
        JobActive: An extraction for this course is already queued or running (409).
        AIServiceUnavailable: The AI service is down (503).
        QueueFull: The queue is full (429).
    """
    get_or_404(session, Course, course_id)
    if not past_exam_count(session, course_id):
        raise HTTPException(
            http_status.HTTP_422_UNPROCESSABLE_CONTENT, messages.TEMPLATE_NEEDS_PAST_EXAM
        )
    require_ai()
    job = enqueue(
        engine,
        JobRequest(
            JobKind.EXTRACT_TEMPLATE,
            ExtractTemplateInput(),
            course_id=course_id,
            one_per_course=True,
        ),
        queue_settings,
        clock,
    )
    workers.wake()
    return job_public(job)


@router.delete(
    "", status_code=http_status.HTTP_204_NO_CONTENT, responses={http_status.HTTP_404_NOT_FOUND: {}}
)
def delete_template(course_id: ItemId, session: SessionDep) -> Response:
    """Delete the course's template."""
    session.delete(template_or_404(session, course_id))
    session.commit()
    return Response(status_code=http_status.HTTP_204_NO_CONTENT)
