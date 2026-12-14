"""The general answer pipeline: one question to the AI service, no course context."""

from kitzur_contracts.ai_stream import (
    Progress,
    Result,
    Started,
)
from kitzur_contracts.enums import AnswerMode

from app import messages
from app.ai_client import AIServiceBadOutput, AIServiceUnavailable
from app.events import (
    AIRequestSent,
    AnswerSaved,
    CharsReceived,
    FailureReason,
)
from app.job_payloads import (
    GeneralAnswerInput,
    GeneralAnswerResult,
)
from app.pipelines.registry import Context, JobError, PipelineResult


def general_answer(ctx: Context) -> PipelineResult:
    """Stream a general (non-lecture) answer from the AI service.

    Args:
        ctx: Pipeline execution context carrying question input and AI factory.

    Returns:
        Completed answer payload and ``answer_saved`` final event descriptor.

    Raises:
        JobError: Mapped from AI outages (retryable), contract breaks, or timeouts.
    """
    job = GeneralAnswerInput.model_validate(ctx.lease.input)
    ai = ctx.make_ai()
    answer = ""
    try:
        for item in ai.stream_general_answer(job.question):
            match item:
                case Started():
                    ctx.event(AIRequestSent(model=item.model, mode=AnswerMode.GENERAL))
                case Progress():
                    ctx.event(CharsReceived(chars=item.chars))
                case Result():
                    answer = item.answer
    except AIServiceUnavailable as exc:
        raise JobError(
            FailureReason.AI_UNAVAILABLE, messages.AI_UNAVAILABLE, retryable=True
        ) from exc
    except AIServiceBadOutput as exc:
        raise JobError(
            FailureReason.AI_BAD_OUTPUT, messages.AI_INVALID_OUTPUT, retryable=False
        ) from exc
    finally:
        ai.close()

    return PipelineResult(
        result=GeneralAnswerResult(answer=answer),
        final=AnswerSaved(chars=len(answer)),
    )
