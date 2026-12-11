"""Backend to AI service client: explicit timeouts, typed errors, validated NDJSON events."""

import os
from collections.abc import Callable, Iterator
from typing import Annotated, Literal

import httpx
from fastapi import Depends
from pydantic import BaseModel, Field, TypeAdapter, ValidationError

AI_SERVICE_URL = os.getenv("AI_SERVICE_URL", "http://localhost:8001")

# Connect fast, let the model think. "read" limits the gap between stream lines, not the total.
TIMEOUT = httpx.Timeout(connect=2.0, read=30.0, write=5.0, pool=2.0)
HEALTH_TIMEOUT = httpx.Timeout(2.0)


class Started(BaseModel):
    """The AI service is sending the model request."""

    type: Literal["started"]
    model: str


class Progress(BaseModel):
    """Characters of model output received so far."""

    type: Literal["progress"]
    chars: int = Field(ge=0)


class Result(BaseModel):
    """The final answer; the last event of a successful stream."""

    type: Literal["result"]
    answer: str


class Failed(BaseModel):
    """The model run failed after the stream started."""

    type: Literal["error"]
    detail: str
    # "validation" means the model kept failing output validation: retrying will not help.
    code: str | None = None


class ValidatorRetry(BaseModel):
    """The model output failed validation and the AI service asked it once more."""

    type: Literal["validator_retry"]
    retry: int = Field(ge=1)
    reason: str


class LectureCitation(BaseModel):
    """A model citation: an opaque segment ref (``S1``) and a short quote."""

    segment_ref: str
    quote: str


class LectureResult(BaseModel):
    """The final grounded answer, or an unsupported verdict with a general fallback."""

    type: Literal["result"]
    supported: bool
    answer: str | None = None
    citations: list[LectureCitation] = Field(default_factory=list)
    general_answer: str | None = None


StreamEvent = Annotated[Started | Progress | Result | Failed, Field(discriminator="type")]
EVENTS: TypeAdapter[StreamEvent] = TypeAdapter(StreamEvent)
LectureEvent = Annotated[
    Started | Progress | ValidatorRetry | LectureResult | Failed, Field(discriminator="type")
]
LECTURE_EVENTS: TypeAdapter[LectureEvent] = TypeAdapter(LectureEvent)


class AIServiceUnavailable(Exception):
    """AI service unreachable, timing out, failing with a 5xx, or reporting a failed run."""


class AIServiceBadOutput(Exception):
    """AI service answered, but not with something the contract allows."""


class AIClient:
    """Calls the AI service. One instance per request."""

    def __init__(
        self, base_url: str = AI_SERVICE_URL, transport: httpx.BaseTransport | None = None
    ) -> None:
        """Open an HTTP client.

        Args:
            base_url: AI service root URL.
            transport: Replacement transport; tests pass ``httpx.MockTransport``.
        """
        self._http = httpx.Client(base_url=base_url, timeout=TIMEOUT, transport=transport)

    def close(self) -> None:
        """Release the connection pool."""
        self._http.close()

    def health(self) -> None:
        """Check that the AI service answers its health probe.

        Raises:
            AIServiceUnavailable: It did not answer with a 2xx in time.
        """
        try:
            self._http.get("/health", timeout=HEALTH_TIMEOUT).raise_for_status()
        except httpx.HTTPError as exc:
            raise AIServiceUnavailable(f"ai-service health failed: {exc!r}") from exc

    def stream_general_answer(self, question: str) -> Iterator[Started | Progress | Result]:
        """Ask for a general (non-lecture) answer and yield its stream events.

        Args:
            question: The student question.

        Yields:
            ``started`` and ``progress`` events, then exactly one ``result``.

        Raises:
            AIServiceUnavailable: Unreachable, timed out, 5xx, or a final ``error`` event.
            AIServiceBadOutput: 4xx, a line that breaks the contract, or a stream without a result.
        """
        yield from self._stream("/answer/general", {"question": question}, EVENTS)

    def stream_lecture_answer(
        self, question: str, segments: list[dict[str, str]]
    ) -> Iterator[Started | Progress | ValidatorRetry | LectureResult]:
        """Ask for an answer grounded in retrieved lecture segments and yield its stream events.

        Args:
            question: The student question.
            segments: Excerpts as ``{"ref", "time", "speaker", "text"}`` objects.

        Yields:
            ``started``, ``progress`` and ``validator_retry`` events, then exactly one ``result``.

        Raises:
            AIServiceUnavailable: Unreachable, timed out, 5xx, or a final ``error`` event.
            AIServiceBadOutput: 4xx, a line that breaks the contract, a stream without a
                result, or an ``error`` event with ``code="validation"``.
        """
        payload = {"question": question, "segments": segments}
        yield from self._stream("/answer/lecture", payload, LECTURE_EVENTS)

    def _stream[E](self, path: str, payload: dict, events: TypeAdapter[E]) -> Iterator[E]:
        """POST to a streaming endpoint and yield validated events until the result.

        Developer note: ``HTTPStatusError`` is a subclass of ``HTTPError``, so it must be
        caught first; otherwise every 4xx would turn into a 503 instead of a 502.

        Args:
            path: Endpoint path.
            payload: JSON body.
            events: Validator for one stream line of this endpoint.

        Yields:
            Validated events, ending with the ``result``.
        """
        try:
            with self._http.stream("POST", path, json=payload) as response:
                response.raise_for_status()
                for line in response.iter_lines():
                    if not line:
                        continue
                    event = events.validate_json(line)
                    if isinstance(event, Failed):
                        if event.code == "validation":
                            raise AIServiceBadOutput(
                                f"ai-service validation failed: {event.detail}"
                            )
                        raise AIServiceUnavailable(f"ai-service run failed: {event.detail}")
                    yield event
                    if isinstance(event, Result | LectureResult):
                        return
        except httpx.HTTPStatusError as exc:
            code = exc.response.status_code
            if code < 500:
                raise AIServiceBadOutput(f"ai-service returned {code}") from exc
            raise AIServiceUnavailable(f"ai-service returned {code}") from exc
        except httpx.HTTPError as exc:
            raise AIServiceUnavailable(f"ai-service unreachable: {exc!r}") from exc
        except ValidationError as exc:
            raise AIServiceBadOutput("ai-service event broke the contract") from exc
        raise AIServiceBadOutput("ai-service stream ended without a result")


def get_ai_factory() -> Callable[[], AIClient]:
    """FastAPI dependency: how to open an AI client.

    Developer note: a factory instead of an open client, because background jobs
    outlive the request and must open and close their own client. Tests override it.

    Returns:
        A callable that opens an ``AIClient`` bound to ``AI_SERVICE_URL``.
    """
    return AIClient


AIFactoryDep = Annotated[Callable[[], AIClient], Depends(get_ai_factory)]
