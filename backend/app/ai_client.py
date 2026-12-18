"""Backend to AI service client: explicit timeouts, typed errors, validated NDJSON events."""

from collections.abc import Callable, Iterator
from contextlib import contextmanager
from typing import Annotated

import httpx
from fastapi import Depends, status
from kitzur_contracts.ai_stream import (
    Failed,
    GeneralAnswerRequest,
    LectureAnswerRequest,
    LectureResult,
    LectureSegmentInput,
    LectureStreamEvent,
    Progress,
    Result,
    Started,
    StreamEvent,
    ValidatorRetry,
)
from kitzur_contracts.enums import FailureCode
from kitzur_contracts.exam_stream import (
    GenerateQuestionRequest,
    GenerateQuestionResult,
    GenerateQuestionStreamEvent,
    SolvePartsRequest,
    SolvePartsResult,
    SolvePartsStreamEvent,
)
from kitzur_contracts.search import EmbedRequest, EmbedResponse, RerankRequest, RerankResponse
from kitzur_contracts.template_stream import (
    TemplateExtractRequest,
    TemplateResult,
    TemplateStreamEvent,
)
from pydantic import BaseModel, TypeAdapter, ValidationError

from app import messages
from app.ai_errors import AIServiceBadOutput, AIServiceRejected, AIServiceUnavailable
from app.ai_lecture import LECTURE_RESULT_EVENTS, LectureAnalysisCalls
from app.ai_mode_calls import AIModeCalls
from app.models.common import JsonObject
from app.settings import get_settings

# Connect fast, let the model think. "read" limits the gap between stream lines, not the total.
TIMEOUT = httpx.Timeout(connect=2.0, read=60.0, write=5.0, pool=2.0)
HEALTH_TIMEOUT = httpx.Timeout(2.0)
# Search calls sit in front of every answer: a slow one is skipped, not waited for.
RETRIEVAL_TIMEOUT = httpx.Timeout(15.0, connect=2.0)

# AI service endpoints, and the method every streaming one takes.
HEALTH_PATH = "/health"
GENERAL_ANSWER_PATH = "/answer/general"
LECTURE_ANSWER_PATH = "/answer/lecture"
TEMPLATE_EXTRACT_PATH = "/templates/extract"
EXAM_GENERATE_PATH = "/exams/generate-question"
EXAM_SOLVE_PATH = "/exams/solve-parts"
EMBEDDINGS_PATH = "/embeddings"
RERANK_PATH = "/rerank"
HTTP_POST = "POST"


EVENTS: TypeAdapter[StreamEvent] = TypeAdapter(StreamEvent)
LECTURE_EVENTS: TypeAdapter[LectureStreamEvent] = TypeAdapter(LectureStreamEvent)
TEMPLATE_EVENTS: TypeAdapter[TemplateStreamEvent] = TypeAdapter(TemplateStreamEvent)
QUESTION_EVENTS: TypeAdapter[GenerateQuestionStreamEvent] = TypeAdapter(GenerateQuestionStreamEvent)
SOLVE_EVENTS: TypeAdapter[SolvePartsStreamEvent] = TypeAdapter(SolvePartsStreamEvent)
RESULT_EVENTS = (Result, LectureResult, TemplateResult, GenerateQuestionResult, SolvePartsResult)


class AIClient(LectureAnalysisCalls, AIModeCalls):
    """Calls the AI service. One instance per request."""

    def __init__(
        self, base_url: str | None = None, transport: httpx.BaseTransport | None = None
    ) -> None:
        """Open an HTTP client.

        Args:
            base_url: AI service root URL; defaults to ``Settings.ai_service_url``.
            transport: Replacement transport; tests pass ``httpx.MockTransport``.
        """
        self._http = httpx.Client(
            base_url=base_url or get_settings().ai_service_url, timeout=TIMEOUT, transport=transport
        )

    def close(self) -> None:
        """Release the connection pool."""
        self._http.close()

    def health(self) -> None:
        """Check that the AI service answers its health probe.

        Raises:
            AIServiceUnavailable: It did not answer with a 2xx in time.
        """
        try:
            self._http.get(HEALTH_PATH, timeout=HEALTH_TIMEOUT).raise_for_status()
        except httpx.HTTPError as exc:
            raise AIServiceUnavailable(messages.AI_HEALTH_FAILED.format(error=exc)) from exc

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
        body = GeneralAnswerRequest(question=question)
        yield from self._stream(GENERAL_ANSWER_PATH, body.model_dump(mode="json"), EVENTS)

    def stream_lecture_answer(
        self, question: str, segments: list[LectureSegmentInput]
    ) -> Iterator[Started | Progress | ValidatorRetry | LectureResult]:
        """Ask for an answer grounded in retrieved lecture segments and yield its stream events.

        Args:
            question: The student question.
            segments: The retrieved excerpts, each labelled with an opaque ref.

        Yields:
            ``started``, ``progress`` and ``validator_retry`` events, then exactly one ``result``.

        Raises:
            AIServiceUnavailable: Unreachable, timed out, 5xx, or a final ``error`` event.
            AIServiceBadOutput: 4xx, a line that breaks the contract, a stream without a
                result, or an ``error`` event with ``code="validation"``.
        """
        body = LectureAnswerRequest(question=question, segments=segments)
        yield from self._stream(LECTURE_ANSWER_PATH, body.model_dump(mode="json"), LECTURE_EVENTS)

    def stream_template_extract(
        self, body: TemplateExtractRequest
    ) -> Iterator[Started | Progress | ValidatorRetry | TemplateResult]:
        """Ask for an exam template extracted from past exams and yield its stream events.

        Args:
            body: The course name and its past exams, newest first, with their weights.

        Yields:
            ``started``, ``progress`` and ``validator_retry`` events, then exactly one ``result``.

        Raises:
            AIServiceUnavailable: Unreachable, timed out, 5xx, or a final ``error`` event.
            AIServiceBadOutput: 4xx, a line that breaks the contract, a stream without a
                result, or an ``error`` event with ``code="validation"``.
        """
        payload = body.model_dump(mode="json")
        yield from self._stream(TEMPLATE_EXTRACT_PATH, payload, TEMPLATE_EVENTS)

    def stream_generate_question(
        self, body: GenerateQuestionRequest
    ) -> Iterator[Started | Progress | ValidatorRetry | GenerateQuestionResult]:
        """Ask for one mock exam question written from its template question.

        Args:
            body: The template question, any shared parent, excerpts and retry feedback.

        Yields:
            ``started``, ``progress`` and ``validator_retry`` events, then exactly one ``result``.

        Raises:
            AIServiceUnavailable: Unreachable, timed out, 5xx, or a final ``error`` event.
            AIServiceBadOutput: 4xx, a line that breaks the contract, a stream without a
                result, or an ``error`` event with ``code="validation"``.
        """
        payload = body.model_dump(mode="json")
        yield from self._stream(EXAM_GENERATE_PATH, payload, QUESTION_EVENTS)

    def stream_solve_parts(
        self, body: SolvePartsRequest
    ) -> Iterator[Started | Progress | ValidatorRetry | SolvePartsResult]:
        """Ask an independent solver to answer a question's choice and final parts.

        Args:
            body: The question without its keys, and the parts to answer.

        Yields:
            ``started``, ``progress`` and ``validator_retry`` events, then exactly one ``result``.

        Raises:
            AIServiceUnavailable: Unreachable, timed out, 5xx, or a final ``error`` event.
            AIServiceBadOutput: 4xx, a line that breaks the contract, a stream without a
                result, or an ``error`` event with ``code="validation"``.
        """
        yield from self._stream(EXAM_SOLVE_PATH, body.model_dump(mode="json"), SOLVE_EVENTS)

    def embed_texts(self, texts: list[str]) -> EmbedResponse:
        """Embed texts for search, one vector per text; ``enabled=False`` when offline.

        Raises:
            AIServiceUnavailable: Unreachable, timed out or 5xx.
            AIServiceBadOutput: 4xx, a reply outside the contract, or not one vector per text.
        """
        reply = self._call(EMBEDDINGS_PATH, EmbedRequest(texts=texts), EmbedResponse)
        if reply.enabled and len(reply.vectors) != len(texts):
            raise AIServiceBadOutput(messages.AI_REPLY_COUNT)
        return reply

    def rerank_documents(self, query: str, documents: list[str]) -> RerankResponse:
        """Score candidate excerpts for a question, one score per excerpt; may be disabled.

        Raises:
            AIServiceUnavailable: Unreachable, timed out or 5xx.
            AIServiceBadOutput: 4xx, a reply outside the contract, or not one score per excerpt.
        """
        body = RerankRequest(query=query, documents=documents)
        reply = self._call(RERANK_PATH, body, RerankResponse)
        if reply.enabled and len(reply.scores) != len(documents):
            raise AIServiceBadOutput(messages.AI_REPLY_COUNT)
        return reply

    def _call[R: BaseModel](
        self, path: str, body: BaseModel | None, reply: type[R], method: str = HTTP_POST
    ) -> R:
        """Send a JSON request (POST by default) and validate the reply, with the search timeout."""
        with _mapped_errors():
            payload = None if body is None else body.model_dump(mode="json")
            response = self._http.request(method, path, json=payload, timeout=RETRIEVAL_TIMEOUT)
            response.raise_for_status()
            return reply.model_validate_json(response.content)

    def _stream[E](self, path: str, payload: JsonObject, events: TypeAdapter[E]) -> Iterator[E]:
        """POST to a streaming endpoint and yield validated events until the result.

        Args:
            path: Endpoint path.
            payload: JSON body.
            events: Validator for one stream line of this endpoint.

        Yields:
            Validated events, ending with the ``result``.
        """
        with _mapped_errors(), self._http.stream(HTTP_POST, path, json=payload) as response:
            response.raise_for_status()
            for line in response.iter_lines():
                if not line:
                    continue
                event = events.validate_json(line)
                if isinstance(event, Failed):
                    if event.code is FailureCode.VALIDATION:
                        raise AIServiceBadOutput(
                            messages.AI_VALIDATION_FAILED.format(detail=event.detail)
                        )
                    raise AIServiceUnavailable(messages.AI_RUN_FAILED.format(detail=event.detail))
                yield event
                if isinstance(event, (*RESULT_EVENTS, *LECTURE_RESULT_EVENTS)):
                    return
        raise AIServiceBadOutput(messages.AI_STREAM_WITHOUT_RESULT)


@contextmanager
def _mapped_errors() -> Iterator[None]:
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


def get_ai_factory() -> Callable[[], AIClient]:
    """FastAPI dependency: how to open an AI client.

    Developer note: a factory instead of an open client, because background jobs
    outlive the request and must open and close their own client. Tests override it.

    Returns:
        A callable that opens an ``AIClient`` bound to ``Settings.ai_service_url``.
    """
    return AIClient


AIFactoryDep = Annotated[Callable[[], AIClient], Depends(get_ai_factory)]
