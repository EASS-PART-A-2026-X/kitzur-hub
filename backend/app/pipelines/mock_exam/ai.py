"""The two AI calls of mock exam generation, with their progress recorded as job events."""

from kitzur_contracts.enums import AnswerMode
from kitzur_contracts.exam_stream import (
    GenerateQuestionRequest,
    GenerateQuestionResult,
    SolvePartsRequest,
    SolvePartsResult,
)
from kitzur_contracts.mock_exams import GeneratedQuestionDraft, SolvedPartAnswer

from app.ai_client import AIClient
from app.pipelines.ai_stream import AIStreamBadOutput, relay_ai_stream
from app.pipelines.mock_exam.checks import QuestionRejected
from app.pipelines.registry import Context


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
        QuestionRejected: The AI service gave up on a valid draft (its last reason is kept).
        AIServiceUnavailable: The AI service is down (the job is retried).
    """
    stream = ai.stream_generate_question(body)
    try:
        return relay_ai_stream(ctx, stream, AnswerMode.EXAM_QUESTION, GenerateQuestionResult).draft
    except AIStreamBadOutput as error:
        raise QuestionRejected(error.reason) from error


def solve_parts(ctx: Context, ai: AIClient, body: SolvePartsRequest) -> list[SolvedPartAnswer]:
    """Ask an independent solver for the target parts' answers, recording its progress.

    Args:
        ctx: Pipeline execution context.
        ai: Open AI client.
        body: The question without keys, and the parts to answer.

    Returns:
        One answer per part the solver answered.

    Raises:
        AIStreamBadOutput: The solver gave no valid answers. Its reason is about the solver's
            own output, so it is never sent to the generator as feedback.
        AIServiceUnavailable: The AI service is down (the job is retried).
    """
    stream = ai.stream_solve_parts(body)
    return relay_ai_stream(ctx, stream, AnswerMode.EXAM_SOLVE, SolvePartsResult).solution.answers
