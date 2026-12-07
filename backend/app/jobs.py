"""Background jobs: run a pipeline and record each real step as a stored JobEvent.

Rules (docs/plan.md, "Real progress"): an event is written only where the work
happens, and carries a measured fact. No timers, no estimated percentages.
"""

from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import Engine, func
from sqlmodel import Session, col, select

from app.ai_client import (
    AIClient,
    AIServiceBadOutput,
    AIServiceUnavailable,
    Progress,
    Result,
    Started,
)
from app.models import Job, JobEvent, JobStatus

FINISHED = (JobStatus.DONE, JobStatus.FAILED)


def record(session: Session, job: Job, type_: str, **facts: Any) -> None:
    """Append one event to a job and commit it together with any pending job change.

    Developer note: committing the final event and the final status in one
    transaction means a reader never sees a finished job without its last event.

    Args:
        session: Open session.
        job: The job the event belongs to.
        type_: Event type, for example ``chars_received``.
        **facts: The measured facts of this step.
    """
    last = session.exec(select(func.max(JobEvent.seq)).where(JobEvent.job_id == job.id)).one()
    assert job.id is not None
    session.add(
        JobEvent(job_id=job.id, seq=(last or 0) + 1, type=type_, data=facts, at=datetime.now(UTC))
    )
    session.add(job)
    session.commit()


def fail(session: Session, job: Job, reason: str, error: str) -> None:
    """Mark a job failed and record why, in one commit.

    Args:
        session: Open session.
        job: The job.
        reason: Machine-readable reason stored on the event.
        error: Message stored on the job.
    """
    job.status = JobStatus.FAILED
    job.error = error
    job.finished_at = datetime.now(UTC)
    record(session, job, "failed", reason=reason)


def run_general_answer(engine: Engine, job_id: int, make_ai: Callable[[], AIClient]) -> None:
    """Pipeline: ask the AI service for a general answer and save it.

    Events: ``ai_request_sent`` (model), ``chars_received`` (chars, once per AI
    progress event), then ``answer_saved`` (chars) or ``failed`` (reason).

    Args:
        engine: Database engine (the request's session is closed by now).
        job_id: The queued job.
        make_ai: Opens an AI service client.
    """
    with Session(engine) as session:
        job = session.get(Job, job_id)
        assert job is not None
        job.status = JobStatus.RUNNING
        session.add(job)
        session.commit()

        ai = make_ai()
        answer = ""
        try:
            for event in ai.stream_general_answer(job.input["question"]):
                match event:
                    case Started():
                        record(session, job, "ai_request_sent", model=event.model)
                    case Progress():
                        record(session, job, "chars_received", chars=event.chars)
                    case Result():
                        answer = event.answer
        except AIServiceUnavailable:
            fail(session, job, "ai_unavailable", "AI service unavailable")
            return
        except AIServiceBadOutput:
            fail(session, job, "ai_bad_output", "AI service returned invalid output")
            return
        finally:
            ai.close()

        job.status = JobStatus.DONE
        job.result = {"answer": answer}
        job.finished_at = datetime.now(UTC)
        record(session, job, "answer_saved", chars=len(answer))


def fail_unfinished(engine: Engine) -> int:
    """Fail jobs a previous process left queued or running.

    Developer note: a job runs in a thread of the process that created it, so after
    a restart nothing will ever finish it. Failing it tells the user to retry.

    Args:
        engine: Database engine.

    Returns:
        How many jobs were failed.
    """
    with Session(engine) as session:
        stuck = session.exec(select(Job).where(col(Job.status).not_in(FINISHED))).all()
        for job in stuck:
            fail(session, job, "restart", "interrupted by a restart")
        return len(stuck)
