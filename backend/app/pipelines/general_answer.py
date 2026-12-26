"""The general answer pipeline: one question to the AI service, no course context."""

from kitzur_contracts.ai_stream import Result
from kitzur_contracts.enums import AnswerMode

from app import messages
from app.ai_client import AIClient
from app.events import AnswerSaved, FailureReason
from app.job_payloads import (
    GeneralAnswerInput,
    GeneralAnswerResult,
)
from app.pipelines.ai_failures import ai_errors_as_job_errors
from app.pipelines.ai_stream import relay_ai_stream
from app.pipelines.registry import Context, JobError, PipelineResult


def ask_general(ctx: Context, ai: AIClient, question: str) -> str:
    """Ask for a general-knowledge answer and refuse a blank one.

    Args:
        ctx: Pipeline execution context.
        ai: Open AI client.
        question: The student question.

    Returns:
        The answer, trimmed.

    Raises:
        JobError: ``ai_bad_output`` when the model returned no text.
    """
    stream = ai.stream_general_answer(question)
    answer = relay_ai_stream(ctx, stream, AnswerMode.GENERAL, Result).answer.strip()
    if not answer:
        raise JobError(
            FailureReason.AI_BAD_OUTPUT, messages.GENERAL_FALLBACK_EMPTY, retryable=False
        )
    return answer


def general_answer(ctx: Context) -> PipelineResult:
    """Stream a general (non-lecture) answer from the AI service.

    Args:
        ctx: Pipeline execution context carrying question input and AI factory.

    Returns:
        Completed answer payload and ``answer_saved`` final event descriptor.

    Raises:
        JobError: Mapped from AI outages (retryable), contract breaks, blank answers, or timeouts.
    """
    job = GeneralAnswerInput.model_validate(ctx.lease.input)
    ai = ctx.make_ai()
    try:
        with ai_errors_as_job_errors():
            answer = ask_general(ctx, ai, job.question)
    finally:
        ai.close()

    return PipelineResult(
        result=GeneralAnswerResult(answer=answer),
        final=AnswerSaved(chars=len(answer)),
    )
