"""Agent runs as NDJSON event streams."""

import logging
from collections.abc import AsyncIterator

from kitzur_contracts.ai_stream import (
    Failed,
    LectureAnswerOutput,
    LectureAnswerRequest,
    LectureResult,
    Progress,
    Result,
    Started,
    ValidatorRetry,
)
from kitzur_contracts.enums import FailureCode
from kitzur_contracts.template_stream import TemplateExtractRequest, TemplateResult
from kitzur_contracts.templates import ExamTemplateSpec
from pydantic import BaseModel
from pydantic_ai import (
    AgentRunResultEvent,
    AgentStreamEvent,
    OutputToolResultEvent,
    PartDeltaEvent,
    PartStartEvent,
    UnexpectedModelBehavior,
)
from pydantic_ai.messages import TextPart, TextPartDelta, ToolCallPart, ToolCallPartDelta

from app import messages
from app.agents.general import general_agent
from app.agents.lecture import LectureAgentDeps, lecture_agent
from app.agents.template import TEMPLATE_RETRIES, template_agent
from app.prompts import (
    TEMPLATE_ERROR_FORMAT,
    TEMPLATE_ERROR_SEPARATOR,
    TEMPLATE_LOC_SEPARATOR,
    lecture_prompt,
    template_prompt,
)
from app.settings import get_settings

NDJSON = "application/x-ndjson"


# Start of pydantic-ai's message once the output retries (schema or validator) are used up.
# pydantic-ai exposes no structured field for this; a test runs a real exhaustion
# (test_exhausted_retries_end_with_error_and_no_result) and fails if the library rewords it.
OUTPUT_RETRIES_EXHAUSTED = "Exceeded maximum output retries"


logger = logging.getLogger(__name__)


def line(event: BaseModel) -> str:
    """Serialize one stream event as an NDJSON line.

    Args:
        event: A stream event from ``kitzur_contracts.ai_stream``.

    Returns:
        The event as compact JSON followed by a newline.
    """
    return event.model_dump_json() + "\n"


async def general_answer_events(question: str) -> AsyncIterator[str]:
    """Run the general-answer agent and yield its stream events.

    Developer note: once the first line is sent the HTTP status is already 200, so a
    model failure after that point can only be reported as a final ``error`` event.

    Args:
        question: The validated student question.

    Yields:
        NDJSON lines: ``started``, zero or more ``progress``, then ``result`` or ``error``.
    """
    yield line(Started(model=get_settings().ai_model))
    chars = 0
    try:
        async with general_agent.run_stream(question) as run:
            async for delta in run.stream_text(delta=True):
                chars += len(delta)
                yield line(Progress(chars=chars))
            answer = await run.get_output()
    except Exception:
        logger.exception("general answer run failed")
        yield line(Failed(detail=messages.RUN_FAILED))
        return
    yield line(Result(answer=answer))


def received_chars(event: AgentStreamEvent | AgentRunResultEvent) -> int:
    """Count the output characters a stream event adds.

    Args:
        event: One event from ``lecture_agent.run_stream_events``.

    Returns:
        The number of new text or tool argument characters, 0 for other events.
    """
    if isinstance(event, PartStartEvent):
        part = event.part
        if isinstance(part, ToolCallPart):
            return len(part.args_as_json_str()) if part.args else 0
        return len(part.content) if isinstance(part, TextPart) else 0
    if isinstance(event, PartDeltaEvent):
        delta = event.delta
        if isinstance(delta, ToolCallPartDelta) and isinstance(delta.args_delta, str):
            return len(delta.args_delta)
        return len(delta.content_delta) if isinstance(delta, TextPartDelta) else 0
    return 0


def failure_event(exc: Exception) -> Failed:
    """Log a failed structured-output run and map it to its error event.

    Developer note: only spent output retries mean the model keeps giving rejected answers;
    retrying the job would pay for that again. Empty, garbled or filtered responses are
    provider faults that a later attempt can survive. Call it from an ``except`` block, so
    the log keeps the traceback.

    Args:
        exc: The exception the run raised.

    Returns:
        The ``error`` event to stream.
    """
    if not isinstance(exc, UnexpectedModelBehavior):
        logger.exception("agent run failed")
        return Failed(detail=messages.RUN_FAILED, code=FailureCode.PROVIDER)
    if exc.message.startswith(OUTPUT_RETRIES_EXHAUSTED):
        logger.exception("agent output failed validation")
        return Failed(detail=messages.OUTPUT_VALIDATION_FAILED, code=FailureCode.VALIDATION)
    logger.exception("agent got an unusable model response")
    return Failed(detail=messages.UNUSABLE_RESPONSE, code=FailureCode.PROVIDER)


async def lecture_answer_events(body: LectureAnswerRequest) -> AsyncIterator[str]:
    """Run the grounded lecture agent and yield its stream events.

    Developer note: ``run_stream()`` cannot retry after an output validator rejects the
    streamed output, so this uses ``run_stream_events()``, which streams the same deltas
    and runs the whole graph, retries included. The validator reports retries through a
    callback that only queues them; they are drained here between model events.

    Args:
        body: The validated question and lecture excerpts.

    Yields:
        NDJSON lines: ``started``, ``progress`` and ``validator_retry`` events, then
        ``result`` or ``error`` (``code="validation"`` once the retries are used up).
    """
    yield line(Started(model=get_settings().ai_model))
    retries: list[ValidatorRetry] = []
    deps = LectureAgentDeps(
        texts={s.ref: s.text for s in body.segments},
        on_retry=lambda n, reason: retries.append(ValidatorRetry(retry=n, reason=reason)),
    )
    chars = 0
    output: LectureAnswerOutput | None = None
    try:
        async with lecture_agent.run_stream_events(lecture_prompt(body), deps=deps) as stream:
            async for event in stream:
                while retries:
                    yield line(retries.pop(0))
                if added := received_chars(event):
                    chars += added
                    yield line(Progress(chars=chars))
                if isinstance(event, AgentRunResultEvent):
                    output = event.result.output
        if output is None:
            raise RuntimeError(messages.NO_RESULT)
    except Exception as exc:
        failure = failure_event(exc)
    else:
        yield line(LectureResult(**output.model_dump()))
        return
    for retry in retries:
        yield line(retry)
    yield line(failure)


def rejected_output_reason(event: AgentStreamEvent | AgentRunResultEvent) -> str | None:
    """Return why the output tool rejected a template, or None for any other event.

    Developer note: the template agent has no output validator of its own; the contract model
    rejects a broken template while parsing the tool call, and Pydantic AI then returns the
    validation errors to the model as the output tool's result. That result is a list of
    error details, where an accepted output returns plain text.

    Args:
        event: One event from ``template_agent.run_stream_events``.

    Returns:
        The validation errors joined into one reason, or None.
    """
    if not isinstance(event, OutputToolResultEvent) or not isinstance(event.part.content, list):
        return None
    return TEMPLATE_ERROR_SEPARATOR.join(
        _error_text(error) for error in event.part.content if isinstance(error, dict)
    )


def _error_text(error: dict) -> str:
    """Format one Pydantic error detail as ``loc: msg``, or just ``msg`` for a whole-model error.

    Args:
        error: One item of a ``ValidationError.errors()`` list.

    Returns:
        The error as one short line.
    """
    loc = TEMPLATE_LOC_SEPARATOR.join(str(item) for item in error.get("loc", ()))
    msg = str(error.get("msg", ""))
    return TEMPLATE_ERROR_FORMAT.format(loc=loc, msg=msg) if loc else msg


async def template_extract_events(body: TemplateExtractRequest) -> AsyncIterator[str]:
    """Run the template agent over the past exams and yield its stream events.

    Developer note: a rejected template only counts as a retry while one is left
    (``TEMPLATE_RETRIES``); the last rejection ends the run with a ``validation`` error.

    Args:
        body: The validated course name and past exams, newest first.

    Yields:
        NDJSON lines: ``started``, ``progress`` and ``validator_retry`` events, then
        ``result`` or ``error``.
    """
    yield line(Started(model=get_settings().ai_model))
    chars = retries = 0
    output: ExamTemplateSpec | None = None
    try:
        async with template_agent.run_stream_events(template_prompt(body)) as stream:
            async for event in stream:
                if added := received_chars(event):
                    chars += added
                    yield line(Progress(chars=chars))
                reason = rejected_output_reason(event)
                if reason is not None and retries < TEMPLATE_RETRIES:
                    retries += 1
                    yield line(ValidatorRetry(retry=retries, reason=reason))
                if isinstance(event, AgentRunResultEvent):
                    output = event.result.output
        if output is None:
            raise RuntimeError(messages.NO_RESULT)
    except Exception as exc:
        yield line(failure_event(exc))
        return
    yield line(TemplateResult(template=output))
