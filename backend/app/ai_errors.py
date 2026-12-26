"""The typed errors of AI service calls, raised by ``AIClient`` and mapped to HTTP answers."""

from collections.abc import Iterator
from contextlib import contextmanager

import httpx
from fastapi import status
from pydantic import ValidationError

from app import messages


class AIServiceUnavailable(Exception):
    """AI service unreachable, timing out, failing with a 5xx, or reporting a failed run."""


class AIServiceBadOutput(Exception):
    """AI service answered, but not with something the contract allows."""


class AIServiceRejected(AIServiceBadOutput):
    """AI service refused a valid request with 400 (live mode without an OpenRouter key)."""


@contextmanager
def mapped_errors() -> Iterator[None]:
    """Turn transport, status and contract failures into the two AI service errors.

    Developer note: ``HTTPStatusError`` is a subclass of ``HTTPError``, so it must be
    caught first; otherwise every 4xx would turn into a 503 instead of a 502.
    """
    try:
        yield
    except httpx.HTTPStatusError as exc:
        code = exc.response.status_code
        text = messages.AI_RETURNED_STATUS.format(code=code)
        if httpx.codes.is_server_error(code):
            raise AIServiceUnavailable(text) from exc
        if code == status.HTTP_400_BAD_REQUEST:
            raise AIServiceRejected(text) from exc
        raise AIServiceBadOutput(text) from exc
    except httpx.HTTPError as exc:
        raise AIServiceUnavailable(messages.AI_UNREACHABLE.format(error=exc)) from exc
    except ValidationError as exc:
        raise AIServiceBadOutput(messages.AI_EVENT_BROKE_CONTRACT) from exc
