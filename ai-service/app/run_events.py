"""Shared machinery that turns one structured-output agent run into NDJSON stream events."""

import logging
import time
from collections.abc import AsyncIterator, Callable, Mapping

from kitzur_contracts.ai_stream import Failed, Progress, Started, ValidatorRetry
from kitzur_contracts.enums import FailureCode
from pydantic import BaseModel
from pydantic_ai import (
    AgentRunResultEvent,
    AgentStreamEvent,
    ModelResponseRejectedEvent,
    OutputToolResultEvent,
    PartDeltaEvent,
    PartStartEvent,
    RetryFeedbackPart,
    UnexpectedModelBehavior,
)
from pydantic_ai.exceptions import OutputTokenLimitExceeded
from pydantic_ai.messages import (
    TextPart,
    TextPartDelta,
    ThinkingPart,
    ThinkingPartDelta,
    ToolCallPart,
    ToolCallPartDelta,
)

from app import messages
from app.mode import PlannedAgent
from app.prompts import OUTPUT_ERROR_FORMAT, OUTPUT_ERROR_SEPARATOR, OUTPUT_LOC_SEPARATOR

# Start of pydantic-ai's message once the output retries (schema or validator) are used up.
# pydantic-ai exposes no structured field for this; a test runs a real exhaustion
# (test_exhausted_retries_end_with_error_and_no_result) and fails if the library rewords it.
OUTPUT_RETRIES_EXHAUSTED = "Exceeded maximum output retries"

# Emit progress at most once per 500 chars or 0.5 s (plus the first chunk and final count).
# Prevents a long LLM stream from writing thousands of SQLite JobEvent rows while keeping
# live UI updates responsive and renewing the backend job lease.
PROGRESS_MIN_CHARS = 500
PROGRESS_MIN_SECONDS = 0.5

logger = logging.getLogger(__name__)


class ProgressThrottle:
    """Coalesce streamed character counts into bounded ``progress`` events.

    Developer note: every ``progress`` line becomes a SQLite write in the backend
    ``jobevent`` table. Emitting on the first chunk, then every ``min_chars`` or
    ``min_seconds``, and flushing the final count caps event volume while keeping live
    progress responsive and renewing the worker lease.
    """

    def __init__(
        self,
        min_chars: int = PROGRESS_MIN_CHARS,
        min_seconds: float = PROGRESS_MIN_SECONDS,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        """Start at zero characters with thresholds and an injectable monotonic clock."""
        self._min_chars = min_chars
        self._min_seconds = min_seconds
        self._clock = clock
        self._chars = 0
        self._emitted = 0
        self._last_time: float | None = None

    def add(self, count: int) -> str | None:
        """Record ``count`` new characters and return a ``progress`` line when due."""
        if count <= 0:
            return None
        self._chars += count
        now = self._clock()
        due = (
            self._last_time is None
            or self._chars - self._emitted >= self._min_chars
            or now - self._last_time >= self._min_seconds
        )
        return self._emit(now) if due else None

    def flush(self) -> str | None:
        """Emit the final total if more characters arrived since the last ``progress`` line."""
        return self._emit(self._clock()) if self._chars > self._emitted else None

    def _emit(self, now: float) -> str:
        """Record ``now`` and serialize the current character total."""
        self._emitted = self._chars
        self._last_time = now
        return line(Progress(chars=self._chars))


def line(event: BaseModel) -> str:
    """Serialize one ``kitzur_contracts`` stream event as a compact NDJSON line."""
    return event.model_dump_json() + "\n"


def received_chars(event: AgentStreamEvent | AgentRunResultEvent) -> int:
    """Count new text, thinking, or tool argument characters added by a stream event."""
    if isinstance(event, PartStartEvent):
        part = event.part
        if isinstance(part, ToolCallPart):
            return len(part.args_as_json_str()) if part.args else 0
        return len(part.content) if isinstance(part, (TextPart, ThinkingPart)) else 0
    if isinstance(event, PartDeltaEvent):
        delta = event.delta
        if isinstance(delta, ToolCallPartDelta) and isinstance(delta.args_delta, str):
            return len(delta.args_delta)
        if isinstance(delta, (TextPartDelta, ThinkingPartDelta)) and isinstance(
            delta.content_delta, str
        ):
            return len(delta.content_delta)
    return 0


def failure_event(exc: Exception) -> Failed:
    """Log a failed structured-output run and map it to its error event.

    Developer note: spent output retries and token-limit cutoffs mean this prompt could not
    produce a valid output (retrying the whole job would pay for the same failure again; a
    mock exam drops the one question instead of aborting). Other unexpected model errors are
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
    if isinstance(exc, OutputTokenLimitExceeded) or exc.message.startswith(
        OUTPUT_RETRIES_EXHAUSTED
    ):
        logger.exception("agent output failed validation")
        return Failed(detail=messages.OUTPUT_VALIDATION_FAILED, code=FailureCode.VALIDATION)
    logger.exception("agent got an unusable model response")
    return Failed(detail=messages.UNUSABLE_RESPONSE, code=FailureCode.PROVIDER)


def rejected_output_reason(event: AgentStreamEvent | AgentRunResultEvent) -> str | None:
    """Return why the output schema rejected the model's output, or None for any other event.

    Developer note: the contract model rejects a broken output while parsing it, and Pydantic AI
    returns the validation errors to the model as a list of error details (invalid JSON is one
    of them). A ``ToolOutput`` agent reports them as the output tool's result, a
    ``PromptedOutput`` agent as the retry feedback of a ``ModelResponseRejectedEvent``. A
    validator's ``ModelRetry`` arrives in the same places as plain text and is skipped here,
    because the validator already reported it through ``on_retry``.

    Args:
        event: One event from ``Agent.run_stream_events``.

    Returns:
        The validation errors joined into one reason, or None.
    """
    if isinstance(event, OutputToolResultEvent):
        content = event.part.content
    elif isinstance(event, ModelResponseRejectedEvent) and isinstance(
        event.reason, RetryFeedbackPart
    ):
        content = event.reason.content
    else:
        return None
    if not isinstance(content, list):
        return None
    errors = [_error_text(error) for error in content if isinstance(error, Mapping)]
    return OUTPUT_ERROR_SEPARATOR.join(errors) if errors else None


def _error_text(error: Mapping[str, object]) -> str:
    """Format one Pydantic error detail as ``loc: msg``, or just ``msg`` for a whole-model error.

    Args:
        error: One item of a ``ValidationError.errors()`` list.

    Returns:
        The error as one short line.
    """
    raw_loc = error.get("loc")
    loc_items = raw_loc if isinstance(raw_loc, tuple | list) else ()
    loc = OUTPUT_LOC_SEPARATOR.join(str(item) for item in loc_items)
    msg = str(error.get("msg", ""))
    return OUTPUT_ERROR_FORMAT.format(loc=loc, msg=msg) if loc else msg


class RetryLog:
    """Rejected outputs of one run, numbered against the agent's retry budget.

    Developer note: an output is rejected in two ways that share one budget: the contract model
    fails to parse it (seen in ``rejected_output_reason``) or the agent's validator raises
    ``ModelRetry`` (reported through ``add``). Only the first ``max_retries`` become
    ``validator_retry`` events, because the rejection after them ends the run with a
    ``validation`` error instead of a retry.
    """

    def __init__(self, max_retries: int) -> None:
        """Start an empty log for an agent with ``max_retries`` output retries.

        Args:
            max_retries: The agent's output retry budget.
        """
        self.max_retries = max_retries
        self.reported = 0
        self.pending: list[str] = []

    def add(self, reason: str) -> None:
        """Queue one rejection reason.

        Args:
            reason: Why the output was rejected.
        """
        self.pending.append(reason)

    def drain(self) -> list[str]:
        """Return the queued rejections still within the budget as NDJSON lines."""
        lines: list[str] = []
        for reason in self.pending:
            if self.reported < self.max_retries:
                self.reported += 1
                lines.append(line(ValidatorRetry(retry=self.reported, reason=reason)))
        self.pending.clear()
        return lines

    def flush_and_drain(self, progress: ProgressThrottle) -> list[str]:
        """Flush pending progress before any queued retries, then return the lines to yield."""
        retries = self.drain()
        if not retries:
            return []
        pending = progress.flush()
        return [pending, *retries] if pending else retries


async def checked_run_events[D, O](
    planned: PlannedAgent[D, O],
    prompt: str,
    deps: D,
    log: RetryLog,
    wrap: Callable[[O], BaseModel],
) -> AsyncIterator[str]:
    """Run a structured-output agent and yield its stream events.

    Developer note: ``run_stream()`` cannot retry after an output validator rejects the
    streamed output, so this uses ``run_stream_events()``, which streams the same deltas and
    runs the whole graph, retries included. Validators only queue their rejections in ``log``;
    they are drained here between model events. The model comes from the plan on every run, so
    a mode switch applies to the next run without rebuilding the agent. Once the first line is
    sent the HTTP status is already 200, so a failure can only be reported as a final ``error``
    event.

    Args:
        planned: The agent to run and its model plan.
        prompt: The user prompt.
        deps: The run's dependencies; their ``on_retry`` is ``log.add``.
        log: The run's rejections, drained between model events.
        wrap: Builds the ``result`` event from the output.

    Yields:
        NDJSON lines: ``started``, ``progress`` and ``validator_retry`` events, then ``result``
        or ``error`` (``code="validation"`` once the retries are used up).
    """
    resolved = planned.plan.resolve()
    yield line(Started(model=resolved.name))
    progress = ProgressThrottle()
    output: O | None = None
    try:
        async with planned.agent.run_stream_events(
            prompt, deps=deps, model=resolved.model, model_settings=resolved.settings
        ) as stream:
            async for event in stream:
                for retry_line in log.flush_and_drain(progress):
                    yield retry_line
                if progress_line := progress.add(received_chars(event)):
                    yield progress_line
                if (reason := rejected_output_reason(event)) is not None:
                    log.add(reason)
                if isinstance(event, AgentRunResultEvent):
                    output = event.result.output
        if output is None:
            raise RuntimeError(messages.NO_RESULT)
        if final_progress := progress.flush():
            yield final_progress
        last = wrap(output)
    except Exception as exc:
        last = failure_event(exc)
    for retry_line in log.drain():
        yield retry_line
    yield line(last)
