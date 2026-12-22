"""Background jobs: enqueue work, list jobs, read state, and follow stored events (SSE)."""

import asyncio
from collections.abc import AsyncGenerator
from typing import Annotated

from fastapi import APIRouter, Header
from fastapi import status as http_status
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import StreamingResponse
from sqlalchemy import Engine
from sqlmodel import Session, col, select

from app.deps import (
    PAGE_SIZE_DEFAULT,
    ItemId,
    ItemIdQuery,
    Limit,
    Offset,
    RequireAI,
    SessionDep,
    get_or_404,
)
from app.job_payloads import GeneralAnswerInput, JobPublic, job_public
from app.models.job import GeneralAnswerCreate, Job, JobEvent, JobEventPublic, JobKind, JobStatus
from app.queue.enqueue import JobRequest, enqueue
from app.queue.settings import FINISHED
from app.queue.throttle import RateLimitBody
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
    course_id: ItemIdQuery = None,
    status: JobStatus | None = None,
    kind: JobKind | None = None,
    limit: Limit = PAGE_SIZE_DEFAULT,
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
    responses={
        http_status.HTTP_429_TOO_MANY_REQUESTS: {"model": RateLimitBody},
        http_status.HTTP_503_SERVICE_UNAVAILABLE: {},
    },
)
def create_general_answer(
    body: GeneralAnswerCreate,
    require_ai: RequireAI,
    engine: EngineDep,
    queue_settings: QueueSettingsDep,
    clock: ClockDep,
    workers: WorkersDep,
) -> JobPublic:
    """Enqueue a job that fetches a short general (non-lecture) answer.

    Args:
        body: The question.
        require_ai: Raises ``AIServiceUnavailable`` (503) when the AI service is down.
        engine: The app's database engine.
        queue_settings: The app's queue settings.
        clock: The app's clock.
        workers: The app's worker pool, woken after the enqueue.

    Returns:
        The queued job; follow it at ``/jobs/{id}/events``.

    Raises:
        AIServiceUnavailable: The AI service is down (503).
        QueueFull: The queue is full (429).
    """
    require_ai()

    job = enqueue(
        engine,
        JobRequest(JobKind.GENERAL_ANSWER, GeneralAnswerInput(question=body.question)),
        queue_settings,
        clock,
    )

    workers.wake()
    return job_public(job)


@router.get("/{job_id}", response_model=JobPublic)
def read_job(job_id: ItemId, session: SessionDep) -> JobPublic:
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


def read_events(engine: Engine, job_id: int, after: int) -> tuple[bool, bool, list[JobEvent]]:
    """Read a job's state and its stored events after ``after`` in one short session.

    Developer note: the status is read before the events. The final event is committed with
    the final status, so once the status says finished, the events read next are complete.

    Args:
        engine: Database engine.
        job_id: Job id.
        after: Last ``seq`` the caller already has.

    Returns:
        Whether the job is gone, whether it is finished, and the new events oldest first.
    """
    with Session(engine) as session:
        job = session.get(Job, job_id)
        finished = job is not None and job.status in FINISHED
        rows = list(
            session.exec(
                select(JobEvent)
                .where(JobEvent.job_id == job_id, col(JobEvent.seq) > after)
                .order_by(col(JobEvent.seq))
            ).all()
        )
    return job is None, finished, rows


async def event_stream(
    engine: Engine,
    job_id: int,
    after: int,
    poll: float = POLL_SECONDS,
    heartbeat: float = HEARTBEAT_SECONDS,
) -> AsyncGenerator[str]:
    """Replay a job's stored events after ``after``, then follow new ones until it ends.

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
        # The read is synchronous SQLite; in a thread it never stalls the event loop that
        # serves every other request and stream.
        gone, finished, rows = await run_in_threadpool(read_events, engine, job_id, after)
        for row in rows:
            yield sse(row)
            after = row.seq
        if finished or gone:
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
    job_id: ItemId,
    engine: EngineDep,
    last_event_id: Annotated[int, Header(ge=0)] = 0,
) -> EventStreamResponse:
    """Stream a job's progress as Server-Sent Events.

    A finished job replays its stored events and the stream ends; a running job
    streams new events as the pipeline writes them. A reconnecting browser sends
    ``Last-Event-ID`` and receives only the events after it.

    Developer note: no ``SessionDep`` here. FastAPI closes it only after the response has been
    sent, so every open stream would hold a database connection until its job ends.

    Args:
        job_id: Job id.
        engine: The app's database engine; the check and each poll open their own short session.
        last_event_id: ``seq`` of the last event the client already has.

    Returns:
        A ``text/event-stream`` response.
    """
    with Session(engine) as session:
        get_or_404(session, Job, job_id)
    return EventStreamResponse(
        event_stream(engine, job_id, last_event_id),
        headers=SSE_HEADERS,
    )
