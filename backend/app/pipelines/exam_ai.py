"""The two AI calls of mock exam generation, with their progress recorded as job events."""

from kitzur_contracts.ai_stream import Progress, Started, ValidatorRetry
from kitzur_contracts.enums import AnswerMode
from kitzur_contracts.exam_stream import (
    GenerateQuestionRequest,
    GenerateQuestionResult,
    SolvePartsRequest,
    SolvePartsResult,
)
from kitzur_contracts.mock_exams import GeneratedQuestionDraft, SolvedPartAnswer

from app import messages
from app.ai_client import AIClient, AIServiceBadOutput
from app.events import AIRequestSent, CharsReceived, ValidatorRetried
from app.pipelines.exam_checks import QuestionRejected
from app.pipelines.registry import Context


def _relay(ctx: Context, item: Started | Progress | ValidatorRetry, mode: AnswerMode) -> None:
    """Record one progress event of an AI stream."""
    match item:
        case Started():
            ctx.event(AIRequestSent(model=item.model, mode=mode))
        case Progress():
            ctx.event(CharsReceived(chars=item.chars))
        case ValidatorRetry():
            ctx.event(ValidatorRetried(retry=item.retry, reason=item.reason))


def generate_draft(
    ctx: Context, ai: AIClient, body: GenerateQuestionRequest
) -> GeneratedQuestionDraft:
    """Ask the AI for one question draft, recording its progress.

    Args:
        ctx: Pipeline execution context.
        ai: Open AI client.
        body: The generation request.

    Returns:
        The draft.

    Raises:
        QuestionRejected: The AI service gave up on a valid draft.
        AIServiceUnavailable: The AI service is down (the job is retried).
    """
    last_reason: str | None = None
    try:
        for item in ai.stream_generate_question(body):
            if isinstance(item, GenerateQuestionResult):
                return item.draft
            if isinstance(item, ValidatorRetry):
                last_reason = item.reason
            _relay(ctx, item, AnswerMode.EXAM_QUESTION)
    except AIServiceBadOutput as error:
        raise QuestionRejected(last_reason or messages.AI_INVALID_OUTPUT) from error
    raise QuestionRejected(messages.AI_NO_RESULT)


def solve_parts(ctx: Context, ai: AIClient, body: SolvePartsRequest) -> list[SolvedPartAnswer]:
    """Ask an independent solver for the target parts' answers, recording its progress.

    Args:
        ctx: Pipeline execution context.
        ai: Open AI client.
        body: The question without keys, and the parts to answer.

    Returns:
        One answer per part the solver answered.

    Raises:
        QuestionRejected: The AI service gave up on valid answers.
        AIServiceUnavailable: The AI service is down (the job is retried).
    """
    last_reason: str | None = None
    try:
        for item in ai.stream_solve_parts(body):
            if isinstance(item, SolvePartsResult):
                return item.solution.answers
            if isinstance(item, ValidatorRetry):
                last_reason = item.reason
            _relay(ctx, item, AnswerMode.EXAM_SOLVE)
    except AIServiceBadOutput as error:
        raise QuestionRejected(last_reason or messages.AI_INVALID_OUTPUT) from error
    raise QuestionRejected(messages.AI_NO_RESULT)
