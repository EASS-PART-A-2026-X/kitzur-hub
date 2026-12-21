"""Ask the lecture: enqueue a course question answered from its lecture transcripts."""

from fastapi import APIRouter, HTTPException
from fastapi import status as http_status

from app import messages
from app.deps import ItemId, RequireAI, SessionDep, get_or_404
from app.job_payloads import AskLectureInput, JobPublic, job_public
from app.models.course import Course
from app.models.job import AskLectureCreate, JobKind
from app.models.lecture import Lecture
from app.queue.enqueue import JobRequest, enqueue
from app.queue.throttle import RateLimitBody
from app.state import ClockDep, EngineDep, QueueSettingsDep, WorkersDep

router = APIRouter(tags=["ask"])


@router.post(
    "/courses/{course_id}/ask",
    status_code=http_status.HTTP_202_ACCEPTED,
    response_model=JobPublic,
    responses={
        http_status.HTTP_404_NOT_FOUND: {},
        http_status.HTTP_409_CONFLICT: {},
        http_status.HTTP_429_TOO_MANY_REQUESTS: {"model": RateLimitBody},
        http_status.HTTP_503_SERVICE_UNAVAILABLE: {},
    },
)
def ask_course(
    course_id: ItemId,
    body: AskLectureCreate,
    session: SessionDep,
    require_ai: RequireAI,
    engine: EngineDep,
    queue_settings: QueueSettingsDep,
    clock: ClockDep,
    workers: WorkersDep,
) -> JobPublic:
    """Enqueue a job that answers a question from the course's lectures.

    Args:
        course_id: Course to search in.
        body: The question and an optional single lecture scope.
        session: Open session.
        require_ai: Raises ``AIServiceUnavailable`` (503) when the AI service is down.
        engine: The app's database engine.
        queue_settings: The app's queue settings.
        clock: The app's clock.
        workers: The app's worker pool, woken after the enqueue.

    Returns:
        The queued job; follow it at ``/jobs/{id}/events``.

    Raises:
        HTTPException: 404 unknown course or a lecture outside it.
        JobActive: The course already has a question in progress (409: one paid answer at
            a time, even from a second tab).
        AIServiceUnavailable: The AI service is down (503).
        QueueFull: The queue is full (429).
    """
    get_or_404(session, Course, course_id)
    if body.lecture_id is not None:
        lecture = session.get(Lecture, body.lecture_id)
        if lecture is None or lecture.course_id != course_id:
            raise HTTPException(
                http_status.HTTP_404_NOT_FOUND,
                detail=messages.LECTURE_NOT_IN_COURSE.format(
                    lecture_id=body.lecture_id, course_id=course_id
                ),
            )

    require_ai()

    job = enqueue(
        engine,
        JobRequest(
            JobKind.ASK_LECTURE,
            AskLectureInput(question=body.question, lecture_id=body.lecture_id),
            course_id=course_id,
            one_per_course=True,
        ),
        queue_settings,
        clock,
    )

    workers.wake()
    return job_public(job)
