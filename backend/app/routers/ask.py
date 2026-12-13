"""Ask the lecture: enqueue a course question answered from its lecture transcripts."""

from fastapi import APIRouter, HTTPException, Request
from fastapi import status as http_status

from app.ai_client import AIFactoryDep, AIServiceUnavailable
from app.deps import SessionDep, get_or_404
from app.job_payloads import AskLectureInput, JobPublic, job_public
from app.models.course import Course
from app.models.job import AskLectureCreate, JobKind
from app.models.lecture import Lecture
from app.queue.enqueue import enqueue
from app.queue.errors import JobActive, QueueFull

router = APIRouter(tags=["ask"])


@router.post(
    "/courses/{course_id}/ask",
    status_code=http_status.HTTP_202_ACCEPTED,
    response_model=JobPublic,
    responses={404: {}, 409: {}, 429: {}, 503: {}},
)
def ask_course(
    course_id: int,
    body: AskLectureCreate,
    session: SessionDep,
    request: Request,
    make_ai: AIFactoryDep,
) -> JobPublic:
    """Enqueue a job that answers a question from the course's lectures.

    Args:
        course_id: Course to search in.
        body: The question and an optional single lecture scope.
        session: Open session.
        request: Current request (its app owns the engine, queue settings, and workers).
        make_ai: Opens an AI service client.

    Returns:
        The queued job; follow it at ``/jobs/{id}/events``.

    Raises:
        HTTPException: 404 unknown course or a lecture outside it, 409 when the course
            already has a question in progress (one paid answer at a time, even from a
            second tab), 503 when the AI service is down, or 429 when the queue is full.
    """
    get_or_404(session, Course, course_id)
    if body.lecture_id is not None:
        lecture = session.get(Lecture, body.lecture_id)
        if lecture is None or lecture.course_id != course_id:
            raise HTTPException(
                http_status.HTTP_404_NOT_FOUND,
                detail=f"Lecture {body.lecture_id} not found in course {course_id}",
            )

    ai = make_ai()
    try:
        ai.health()
    except AIServiceUnavailable as exc:
        raise HTTPException(
            http_status.HTTP_503_SERVICE_UNAVAILABLE, detail="AI service unavailable"
        ) from exc
    finally:
        ai.close()

    try:
        job = enqueue(
            request.app.state.engine,
            JobKind.ASK_LECTURE,
            AskLectureInput(question=body.question, lecture_id=body.lecture_id),
            request.app.state.queue_settings,
            request.app.state.clock,
            course_id=course_id,
            one_per_course=True,
        )
    except JobActive as exc:
        raise HTTPException(
            http_status.HTTP_409_CONFLICT, detail="A question in this course is still in progress"
        ) from exc
    except QueueFull as exc:
        raise HTTPException(
            http_status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Job queue is full, try again soon",
            headers={"Retry-After": "5"},
        ) from exc

    request.app.state.workers.wake()
    return job_public(job)
