"""Background jobs: enqueue work, list jobs, read state, and follow stored events (SSE)."""

import asyncio
from collections.abc import AsyncGenerator
from typing import Annotated

from fastapi import APIRouter, Header, HTTPException
from fastapi import status as http_status
from fastapi.responses import StreamingResponse
from sqlalchemy import Engine
from sqlmodel import Session, col, select

from app.ai_client import AIFactoryDep, AIServiceUnavailable
from app.deps import Limit, Offset, SessionDep, get_or_404
from app.job_payloads import GeneralAnswerInput, JobPublic, job_public
from app.models.job import GeneralAnswerCreate, Job, JobEvent, JobEventPublic, JobKind, JobStatus
from app.queue.enqueue import enqueue
from app.queue.errors import QueueFull
from app.queue.settings import FINISHED
from app.state import ClockDep, EngineDep, QueueSettingsDep, WorkersDep

router = APIRouter(prefix="/jobs", tags=["jobs"])

POLL_SECONDS = 0.25
HEARTBEAT_SECONDS = 15.0


class EventStreamResponse(StreamingResponse):
    """A Server-Sent Events stream; its media type also places the event schema in OpenAPI."""

    media_type = "text/event-stream"


SSE_HEADERS = {
    "Cache-Control": "no-cache",
    # nginx would otherwise buffer the stream and deliver it all at the end.
    "X-Accel-Buffering": "no",
}


@router.get("", response_model=list[JobPublic])
def list_jobs(
    session: SessionDep,
    course_id: int | None = None,
    status: JobStatus | None = None,
    kind: JobKind | None = None,
    limit: Limit = 50,
    offset: Offset = 0,
) -> list[JobPublic]:
    """List jobs newest first, optionally filtered by course, status and kind.

    Args:
        session: Open session.
        course_id: Optional owning course filter.
        status: Optional lifecycle status filter.
        kind: Optional job kind filter.
        limit: Maximum number of jobs returned.
        offset: Pagination offset.

    Returns:
        Matching jobs ordered newest first.
    """
    query = select(Job)
    if course_id is not None:
        query = query.where(Job.course_id == course_id)
    if status is not None:
        query = query.where(Job.status == status)
    if kind is not None:
        query = query.where(Job.kind == kind)
    rows = session.exec(query.order_by(col(Job.id).desc()).offset(offset).limit(limit))
    return [job_public(job) for job in rows]


@router.post(
    "/general-answer",
    status_code=http_status.HTTP_202_ACCEPTED,
    response_model=JobPublic,
    responses={429: {}, 503: {}},
)
def create_general_answer(
    body: GeneralAnswerCreate,
    make_ai: AIFactoryDep,
    engine: EngineDep,
    queue_settings: QueueSettingsDep,
    clock: ClockDep,
    workers: WorkersDep,
) -> JobPublic:
    """Enqueue a job that fetches a short general (non-lecture) answer.

    Args:
        body: The question.
        make_ai: Opens an AI service client.
        engine: The app's database engine.
        queue_settings: The app's queue settings.
        clock: The app's clock.
        workers: The app's worker pool, woken after the enqueue.

    Returns:
        The queued job; follow it at ``/jobs/{id}/events``.

    Raises:
        HTTPException: 503 when the AI service is down, or 429 when the queue is full.
    """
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
            engine,
            JobKind.GENERAL_ANSWER,
            GeneralAnswerInput(question=body.question),
            queue_settings,
            clock,
        )
    except QueueFull as exc:
        raise HTTPException(
            http_status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Job queue is full, try again soon",
            headers={"Retry-After": "5"},
        ) from exc

    workers.wake()
    return job_public(job)


@router.get("/{job_id}", response_model=JobPublic)
def read_job(job_id: int, session: SessionDep) -> JobPublic:
    """Read a job's status and, once done, its result.

    Args:
        job_id: Job id.
        session: Open session.

    Returns:
        The job.
    """
    return job_public(get_or_404(session, Job, job_id))


def sse(event: JobEvent) -> str:
    """Format a stored event as one Server-Sent Events message.

    Args:
        event: Stored job event.

    Returns:
        The message; its ``id`` is the event's ``seq``, so a client can resume.
    """
    # Optional facts a pipeline did not measure are left out, as in storage.
    body = JobEventPublic.from_row(event).model_dump_json(exclude_none=True)
    return f"id: {event.seq}\nevent: {event.type}\ndata: {body}\n\n"


async def event_stream(
    engine: Engine,
    job_id: int,
    after: int,
    poll: float = POLL_SECONDS,
    heartbeat: float = HEARTBEAT_SECONDS,
) -> AsyncGenerator[str]:
    """Replay a job's stored events after ``after``, then follow new ones until it ends.

    Developer note: the job status is read before the events. The final event is
    committed with the final status, so once the status says finished, the events
    read next are complete and the stream can end without losing the last one.

    Args:
        engine: Database engine.
        job_id: Job id.
        after: Last ``seq`` the client already has (0 for all).
        poll: Seconds between database checks while the job runs.
        heartbeat: Seconds of silence before a ``heartbeat`` message.

    Yields:
        SSE messages: stored events, and ``heartbeat`` messages (no id, no progress).
    """
    idle = 0.0
    while True:
        with Session(engine) as session:
            job = session.get(Job, job_id)
            finished = job is not None and job.status in FINISHED
            rows = session.exec(
                select(JobEvent)
                .where(JobEvent.job_id == job_id, col(JobEvent.seq) > after)
                .order_by(col(JobEvent.seq))
            ).all()
        for row in rows:
            yield sse(row)
            after = row.seq
        if finished or job is None:
            return
        idle = 0.0 if rows else idle + poll
        if idle >= heartbeat:
            yield "event: heartbeat\ndata: {}\n\n"
            idle = 0.0
        await asyncio.sleep(poll)


@router.get(
    "/{job_id}/events",
    response_class=EventStreamResponse,
    responses={
        http_status.HTTP_200_OK: {
            "model": JobEventPublic,
            "description": "One SSE message per stored event; each data line is this body.",
        }
    },
)
def follow_job(
    job_id: int,
    session: SessionDep,
    engine: EngineDep,
    last_event_id: Annotated[int, Header(ge=0)] = 0,
) -> EventStreamResponse:
    """Stream a job's progress as Server-Sent Events.

    A finished job replays its stored events and the stream ends; a running job
    streams new events as the pipeline writes them. A reconnecting browser sends
    ``Last-Event-ID`` and receives only the events after it.

    Args:
        job_id: Job id.
        session: Open session.
        engine: The app's database engine, read by the stream after this session closes.
        last_event_id: ``seq`` of the last event the client already has.

    Returns:
        A ``text/event-stream`` response.
    """
    get_or_404(session, Job, job_id)
    return EventStreamResponse(
        event_stream(engine, job_id, last_event_id),
        headers=SSE_HEADERS,
    )
