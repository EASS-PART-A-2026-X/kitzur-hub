"""Exception handlers for errors that several routes raise, registered once per app.

Developer note: routes raise the domain error (``QueueFull``, ``JobActive``,
``AIServiceUnavailable``) and these handlers turn it into the same HTTP answer everywhere,
so a status, message or header cannot drift between two copies.
"""

from fastapi import FastAPI, Request, status
from fastapi.responses import JSONResponse

from app.ai_client import AIServiceUnavailable
from app.queue.errors import JobActive, QueueFull


def queue_full(request: Request, exc: Exception) -> JSONResponse:
    """Answer a full queue with 429 and a hint when to retry."""
    return JSONResponse(
        {"detail": "Job queue is full, try again soon"},
        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
        headers={"Retry-After": "5"},
    )


def job_active(request: Request, exc: Exception) -> JSONResponse:
    """Answer a second question while the course's first one is active with 409."""
    return JSONResponse(
        {"detail": "A question in this course is still in progress"},
        status_code=status.HTTP_409_CONFLICT,
    )


def ai_unavailable(request: Request, exc: Exception) -> JSONResponse:
    """Answer a stopped or failing AI service with 503."""
    return JSONResponse(
        {"detail": "AI service unavailable"},
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
    )


def register_error_handlers(app: FastAPI) -> None:
    """Map the shared domain errors to their HTTP answers.

    Args:
        app: The app to register the handlers on.
    """
    app.add_exception_handler(QueueFull, queue_full)
    app.add_exception_handler(JobActive, job_active)
    app.add_exception_handler(AIServiceUnavailable, ai_unavailable)
