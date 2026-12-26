"""Replay the ready answers of the demo lectures through the keyless offline models.

An "Analyze" click on a seeded lecture runs the real pipeline and ends in a finished, checked
summary. A request without a recording, such as an uploaded lecture, falls back to the generated
demo output. ``scripts/demo_content`` writes the recordings.
"""

from collections.abc import Callable
from contextvars import ContextVar

from pydantic import BaseModel
from pydantic_ai.messages import ModelMessage

from app.recorded_files import find_recording

# The typed request of the running stream, whichever agent serves it.
RUN_REQUEST: ContextVar[BaseModel | None] = ContextVar("run_request", default=None)


def recorded_or(
    build_args: Callable[[list[ModelMessage]], str],
) -> Callable[[list[ModelMessage]], str]:
    """Prefer the running request's recording over a generated demo output.

    Args:
        build_args: Builds the demo output when the request has no recording.

    Returns:
        A builder with the same signature.
    """

    def build(messages: list[ModelMessage]) -> str:
        """Return the recorded output, or the demo one."""
        request = RUN_REQUEST.get()
        recorded = find_recording(request) if request is not None else None
        return build_args(messages) if recorded is None else recorded

    return build
