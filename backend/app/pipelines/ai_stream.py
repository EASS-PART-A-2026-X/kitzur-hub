"""Relay one AI stream into job events and hand back its result, shared by every pipeline."""

from collections.abc import Callable, Iterable

from kitzur_contracts.ai_stream import Progress, Started, ValidatorRetry
from kitzur_contracts.enums import AnswerMode

from app import messages
from app.ai_client import AIServiceBadOutput, AIServiceUnavailable
from app.events import AIRequestSent, CharsReceived, ValidatorRetried
from app.pipelines.registry import Context


class AIStreamBadOutput(AIServiceBadOutput):
    """The AI stream broke its contract or gave up, with the reason worth reporting.

    Attributes:
        reason: The last validator retry's reason when there was one, otherwise a generic
            text; a generator can act on the first, so mock exam questions send it back.
    """

    def __init__(self, reason: str) -> None:
        """Keep the reason.

        Args:
            reason: What went wrong.
        """
        super().__init__(reason)
        self.reason = reason


def relay_ai_stream[R](
    ctx: Context,
    stream: Iterable[Started | Progress | ValidatorRetry | R],
    mode: AnswerMode,
    result_type: type[R],
) -> R:
    """Record each progress event of an AI stream as a job event and return its result.

    Args:
        ctx: Pipeline execution context.
        stream: The AI client's event stream.
        mode: What the AI was asked for, recorded on the ``ai_request_sent`` event.
        result_type: The stream's result event type.

    Returns:
        The result event.

    Raises:
        AIStreamBadOutput: The stream broke the contract, the AI service gave up on a valid
            answer, or the stream ended without a result.
        AIServiceUnavailable: The AI service is down.
    """
    last_retry: str | None = None
    try:
        for item in stream:
            if isinstance(item, result_type):
                return item
            match item:
                case Started():
                    ctx.event(AIRequestSent(model=item.model, mode=mode))
                case Progress():
                    ctx.event(CharsReceived(chars=item.chars))
                case ValidatorRetry():
                    last_retry = item.reason
                    ctx.event(ValidatorRetried(retry=item.retry, reason=item.reason))
    except AIServiceBadOutput as error:
        raise AIStreamBadOutput(last_retry or messages.AI_INVALID_OUTPUT) from error
    # The AI client already raises on a stream without a result; this keeps the type honest.
    raise AIStreamBadOutput(messages.AI_NO_RESULT)


def relay_with_outage_retries[R](
    ctx: Context,
    open_stream: Callable[[], Iterable[Started | Progress | ValidatorRetry | R]],
    mode: AnswerMode,
    result_type: type[R],
) -> R:
    """Relay an AI stream, repeating the call after an outage while the attempt's budget lasts.

    Developer note: for a job of many calls, so one failed call does not throw away the finished
    ones. ``ctx.outages`` decides whether a retry is worth it and bounds how many there are.

    Args:
        ctx: Pipeline execution context.
        open_stream: Makes the call; called again for each retry.
        mode: What the AI was asked for.
        result_type: The stream's result event type.

    Returns:
        The result event.

    Raises:
        AIStreamBadOutput: As in ``relay_ai_stream``; never retried here.
        AIServiceUnavailable: The AI service is down and no retry is left.
        JobError: The job's time limit passed before a retry.
        CallStopped: Another call of the job failed before a retry.
    """
    while True:
        try:
            result = relay_ai_stream(ctx, open_stream(), mode, result_type)
        except AIServiceUnavailable:
            delay = ctx.outages.next_delay()
            if delay is None:
                raise
            ctx.wait(delay)
        else:
            ctx.outages.call_finished()
            return result
