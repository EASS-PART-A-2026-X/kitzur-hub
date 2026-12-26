"""How a pipeline turns AI service failures into typed job failures."""

from collections.abc import Iterator
from contextlib import contextmanager

from app import messages
from app.ai_errors import AIServiceBadOutput, AIServiceUnavailable
from app.events import FailureReason
from app.pipelines.registry import JobError


@contextmanager
def ai_errors_as_job_errors() -> Iterator[None]:
    """Run AI calls so that their failures end the attempt with the right reason.

    Raises:
        JobError: ``ai_unavailable`` (retryable) when the AI service is down, or
            ``ai_bad_output`` (not retryable) when it broke the contract.
    """
    try:
        yield
    except AIServiceUnavailable as exc:
        raise JobError(
            FailureReason.AI_UNAVAILABLE, messages.AI_UNAVAILABLE, retryable=True
        ) from exc
    except AIServiceBadOutput as exc:
        raise JobError(
            FailureReason.AI_BAD_OUTPUT, messages.AI_INVALID_OUTPUT, retryable=False
        ) from exc
