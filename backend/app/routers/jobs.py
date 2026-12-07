"""Background jobs: start one, read its state, follow its stored events live (SSE)."""

import asyncio
from collections.abc import AsyncIterator
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Header, HTTPException, Request, status
from fastapi.responses import StreamingResponse
from sqlalchemy import Engine
from sqlmodel import Session, col, select

from app.ai_client import AIFactoryDep, AIServiceUnavailable
from app.deps import SessionDep, get_or_404
from app.jobs import FINISHED, run_general_answer
from app.models import GeneralAnswerCreate, Job, JobEvent, JobEventPublic, JobKind, JobPublic

router = APIRouter(prefix="/jobs", tags=["jobs"])

POLL_SECONDS = 0.25
HEARTBEAT_SECONDS = 15.0
SSE_HEADERS = {
    "Cache-Control": "no-cache",
    # nginx would otherwise buffer the stream and deliver it all at the end.
    "X-Accel-Buffering": "no",
}


@router.post("/general-answer", status_code=status.HTTP_202_ACCEPTED, response_model=JobPublic)
def create_general_answer(
    body: GeneralAnswerCreate,
    session: SessionDep,
    request: Request,
    background: BackgroundTasks,
    make_ai: AIFactoryDep,
) -> Job:
    """Start a job that fetches a short general (non-lecture) answer.

    Args:
        body: The question.
        session: Open session.
        request: Current request (its app owns the engine).
        background: Runs the job after the response is sent.
        make_ai: Opens an AI service client.

    Returns:
        The queued job; follow it at ``/jobs/{id}/events``.

    Raises:
        HTTPException: 503 (no job created) when the AI service is down.
    """
    ai = make_ai()
    try:
        ai.health()
    except AIServiceUnavailable as exc:
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE, detail="AI service unavailable"
        ) from exc
    finally:
        ai.close()

    job = Job(
        kind=JobKind.GENERAL_ANSWER,
        input={"question": body.question},
        created_at=datetime.now(UTC),
    )
    session.add(job)
    session.commit()
    session.refresh(job)
    assert job.id is not None
    background.add_task(run_general_answer, request.app.state.engine, job.id, make_ai)
    return job


@router.get("/{job_id}", response_model=JobPublic)
def read_job(job_id: int, session: SessionDep) -> Job:
    """Read a job's status and, once done, its result.

    Args:
        job_id: Job id.
        session: Open session.

    Returns:
        The job.
    """
    return get_or_404(session, Job, job_id)


def sse(event: JobEvent) -> str:
    """Format a stored event as one Server-Sent Events message.

    Args:
        event: Stored job event.

    Returns:
        The message; its ``id`` is the event's ``seq``, so a client can resume.
    """
    body = JobEventPublic.model_validate(event, from_attributes=True).model_dump_json()
    return f"id: {event.seq}\nevent: {event.type}\ndata: {body}\n\n"


async def event_stream(
    engine: Engine,
    job_id: int,
    after: int,
    poll: float = POLL_SECONDS,
    heartbeat: float = HEARTBEAT_SECONDS,
) -> AsyncIterator[str]:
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
    response_class=StreamingResponse,
    responses={200: {"content": {"text/event-stream": {}}}},
)
def follow_job(
    job_id: int,
    session: SessionDep,
    request: Request,
    last_event_id: Annotated[int, Header(ge=0)] = 0,
) -> StreamingResponse:
    """Stream a job's progress as Server-Sent Events.

    A finished job replays its stored events and the stream ends; a running job
    streams new events as the pipeline writes them. A reconnecting browser sends
    ``Last-Event-ID`` and receives only the events after it.

    Args:
        job_id: Job id.
        session: Open session.
        request: Current request (its app owns the engine).
        last_event_id: ``seq`` of the last event the client already has.

    Returns:
        A ``text/event-stream`` response.
    """
    get_or_404(session, Job, job_id)
    return StreamingResponse(
        event_stream(request.app.state.engine, job_id, last_event_id),
        media_type="text/event-stream",
        headers=SSE_HEADERS,
    )
