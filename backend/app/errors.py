"""Exception handlers for errors that several routes raise, registered once per app.

Developer note: routes raise the domain error (``QueueFull``, ``JobActive``,
``AIServiceUnavailable``, ``GradingError``, ``QuestionInvalid``) and these handlers turn it into
the same HTTP answer everywhere, so a status, message or header cannot drift between two copies.
"""

from fastapi import FastAPI, Request, status
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from app import messages
from app.ai_client import AIServiceUnavailable
from app.grading_errors import GradingError, GradingProblemBody
from app.importers.common import LinkImportReason
from app.models.job import JobKind
from app.question_build import QuestionInvalid
from app.queue.errors import JobActive, QueueFull

# Long enough for a running answer to free a slot, short enough that a retry feels immediate.
QUEUE_RETRY_AFTER_SECONDS = 5
RETRY_AFTER = "Retry-After"

# What the 409 says, per kind of job the course already has active.
JOB_ACTIVE_BY_KIND: dict[JobKind, str] = {
    JobKind.ASK_LECTURE: messages.JOB_ACTIVE_QUESTION,
    JobKind.EXTRACT_TEMPLATE: messages.JOB_ACTIVE_TEMPLATE,
    JobKind.GENERATE_MOCK_EXAM: messages.JOB_ACTIVE_MOCK_EXAM,
    JobKind.ANALYZE_LECTURE: messages.JOB_ACTIVE_LECTURE_ANALYSIS,
    JobKind.GENERATE_PRACTICE: messages.JOB_ACTIVE_PRACTICE,
}


class DuplicateLecture(BaseModel):
    """409 detail when the same transcript is imported twice into a course."""

    message: str = messages.TRANSCRIPT_DUPLICATE
    lecture_id: int


class LinkImportFailure(BaseModel):
    """422, 502 or 503 detail when a lecture link cannot be imported."""

    message: str
    reason: LinkImportReason


class DuplicateMaterial(BaseModel):
    """409 detail when the same document is uploaded twice into a course."""

    message: str = messages.MATERIAL_DUPLICATE
    material_id: int


def error_body(detail: str) -> dict[str, str]:
    """Shape a message the way FastAPI shapes ``HTTPException`` details.

    Args:
        detail: The message.

    Returns:
        The JSON body.
    """
    return {"detail": detail}


def queue_full(request: Request, exc: Exception) -> JSONResponse:
    """Answer a full queue with 429 and a hint when to retry."""
    return JSONResponse(
        error_body(messages.QUEUE_FULL),
        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
        headers={RETRY_AFTER: str(QUEUE_RETRY_AFTER_SECONDS)},
    )


def job_active(request: Request, exc: Exception) -> JSONResponse:
    """Answer a second job of a kind the course already has active with 409, named by kind."""
    detail = messages.JOB_ACTIVE
    if isinstance(exc, JobActive):
        detail = JOB_ACTIVE_BY_KIND.get(exc.kind, messages.JOB_ACTIVE)
    return JSONResponse(error_body(detail), status_code=status.HTTP_409_CONFLICT)


def ai_unavailable(request: Request, exc: Exception) -> JSONResponse:
    """Answer a stopped or failing AI service with 503."""
    return JSONResponse(
        error_body(messages.AI_UNAVAILABLE),
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
    )


def grading_failed(request: Request, exc: Exception) -> JSONResponse:
    """Answer an attempt that does not fit its question with 422, naming the part and why."""
    detail = exc.problem if isinstance(exc, GradingError) else None
    if detail is None:
        return question_invalid(request, exc)
    return JSONResponse(
        GradingProblemBody(detail=detail).model_dump(mode="json"),
        status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
    )


def question_invalid(request: Request, exc: Exception) -> JSONResponse:
    """Answer a question or filter that points outside its course with 422 and the reason."""
    return JSONResponse(
        error_body(str(exc)),
        status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
    )


def register_error_handlers(app: FastAPI) -> None:
    """Map the shared domain errors to their HTTP answers.

    Args:
        app: The app to register the handlers on.
    """
    app.add_exception_handler(QueueFull, queue_full)
    app.add_exception_handler(JobActive, job_active)
    app.add_exception_handler(AIServiceUnavailable, ai_unavailable)
    app.add_exception_handler(GradingError, grading_failed)
    app.add_exception_handler(QuestionInvalid, question_invalid)
