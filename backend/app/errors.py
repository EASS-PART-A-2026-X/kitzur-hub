"""Exception handlers for errors that several routes raise, registered once per app.

Developer note: routes raise the domain error (``QueueFull``, ``RateLimitExceeded``, ``JobActive``,
``AIServiceUnavailable``, ``GradingError``, ``QuestionInvalid``) and these handlers turn it into
the same HTTP answer everywhere, so a status, message or header cannot drift between two copies.
"""

import json
import logging

from fastapi import FastAPI, Request, Response, status
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from app import messages
from app.ai_client import AIServiceUnavailable
from app.grading_errors import GradingError, GradingProblemBody
from app.importers.common import LinkImportReason
from app.models.course import Course
from app.models.job import JobKind
from app.models.lecture import Lecture
from app.question_build import QuestionInvalid
from app.queue.errors import (
    JobActive,
    JobCourseMissing,
    JobLectureMissing,
    QueueFull,
    RateLimitExceeded,
)
from app.queue.throttle import RateLimitBody

# Long enough for a running answer to free a slot, short enough that a retry feels immediate.
QUEUE_RETRY_AFTER_SECONDS = 5
RETRY_AFTER = "Retry-After"
RATE_LIMIT_LIMIT = "X-RateLimit-Limit"
RATE_LIMIT_REMAINING = "X-RateLimit-Remaining"
RATE_LIMIT_RESET = "X-RateLimit-Reset"
# A 429 is only sent once the window is full, so nothing remains.
RATE_LIMIT_REMAINING_ZERO = "0"
JSON_MEDIA_TYPE = "application/json"
# The part of a validation error that repeats what the client sent.
ERROR_INPUT = "input"

# What the 409 says, per kind of job the course already has active.
JOB_ACTIVE_BY_KIND: dict[JobKind, str] = {
    JobKind.ASK_LECTURE: messages.JOB_ACTIVE_QUESTION,
    JobKind.EXTRACT_TEMPLATE: messages.JOB_ACTIVE_TEMPLATE,
    JobKind.GENERATE_MOCK_EXAM: messages.JOB_ACTIVE_MOCK_EXAM,
    JobKind.ANALYZE_LECTURE: messages.JOB_ACTIVE_LECTURE_ANALYSIS,
    JobKind.GENERATE_PRACTICE: messages.JOB_ACTIVE_PRACTICE,
}


logger = logging.getLogger(__name__)


class QueueFullBody(BaseModel):
    """429 body when the job queue itself is full."""

    detail: str = messages.QUEUE_FULL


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
        QueueFullBody().model_dump(mode="json"),
        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
        headers={RETRY_AFTER: str(QUEUE_RETRY_AFTER_SECONDS)},
    )


def rate_limit_exceeded(request: Request, exc: Exception) -> JSONResponse:
    """Answer a used-up hourly AI limit with 429, the limit that was hit and when to retry."""
    if not isinstance(exc, RateLimitExceeded):
        return queue_full(request, exc)
    problem = exc.problem
    return JSONResponse(
        RateLimitBody(detail=problem).model_dump(mode="json"),
        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
        headers={
            RETRY_AFTER: str(problem.retry_after_seconds),
            RATE_LIMIT_LIMIT: str(problem.limit),
            RATE_LIMIT_REMAINING: RATE_LIMIT_REMAINING_ZERO,
            RATE_LIMIT_RESET: str(exc.reset_at),
        },
    )


def job_active(request: Request, exc: Exception) -> JSONResponse:
    """Answer a second job of a kind the course already has active with 409, named by kind."""
    detail = messages.JOB_ACTIVE
    if isinstance(exc, JobActive):
        detail = JOB_ACTIVE_BY_KIND.get(exc.kind, messages.JOB_ACTIVE)
    return JSONResponse(error_body(detail), status_code=status.HTTP_409_CONFLICT)


def job_course_missing(request: Request, exc: Exception) -> JSONResponse:
    """Answer a job for a course deleted during the request like any unknown course: 404."""
    course_id = exc.course_id if isinstance(exc, JobCourseMissing) else None
    detail = messages.NOT_FOUND.format(resource=Course.__name__, item_id=course_id)
    return JSONResponse(error_body(detail), status_code=status.HTTP_404_NOT_FOUND)


def job_lecture_missing(request: Request, exc: Exception) -> JSONResponse:
    """Answer a job for a lecture deleted during the request like any unknown lecture: 404."""
    lecture_id = exc.lecture_id if isinstance(exc, JobLectureMissing) else None
    detail = messages.NOT_FOUND.format(resource=Lecture.__name__, item_id=lecture_id)
    return JSONResponse(error_body(detail), status_code=status.HTTP_404_NOT_FOUND)


def ai_unavailable(request: Request, exc: Exception) -> JSONResponse:
    """Answer a stopped or failing AI service with 503, and log why it failed."""
    logger.warning("AI service unavailable: %s", exc)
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


def request_invalid(request: Request, exc: Exception) -> Response:
    """Answer an invalid request with 422 and FastAPI's error list, without the input itself.

    Developer note: the input can hold what JSON or UTF-8 cannot carry (``NaN``, a lone
    surrogate), and echoing it would turn the 422 into a 500. A key the client made up still
    shows in ``loc``, so the body is written as ASCII with escapes.
    """
    errors = exc.errors() if isinstance(exc, RequestValidationError) else []
    detail = [{key: error[key] for key in error if key != ERROR_INPUT} for error in errors]
    return Response(
        json.dumps(jsonable_encoder({"detail": detail})),
        status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        media_type=JSON_MEDIA_TYPE,
    )


def register_error_handlers(app: FastAPI) -> None:
    """Map the shared domain errors to their HTTP answers.

    Args:
        app: The app to register the handlers on.
    """
    app.add_exception_handler(QueueFull, queue_full)
    app.add_exception_handler(RateLimitExceeded, rate_limit_exceeded)
    app.add_exception_handler(JobActive, job_active)
    app.add_exception_handler(JobCourseMissing, job_course_missing)
    app.add_exception_handler(JobLectureMissing, job_lecture_missing)
    app.add_exception_handler(RequestValidationError, request_invalid)
    app.add_exception_handler(AIServiceUnavailable, ai_unavailable)
    app.add_exception_handler(GradingError, grading_failed)
    app.add_exception_handler(QuestionInvalid, question_invalid)
