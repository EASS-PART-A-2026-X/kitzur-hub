"""The ask-the-lecture pipeline: retrieve segments, ask the AI, keep only grounded citations."""

from kitzur_contracts.ai_stream import LectureResult, LectureSegmentInput, Result
from kitzur_contracts.enums import AnswerMode
from sqlmodel import Session

from app import messages
from app.ai_client import AIClient, AIServiceBadOutput, AIServiceUnavailable
from app.events import AnswerSaved, FailureReason, SegmentsRetrieved
from app.job_payloads import (
    AskLectureInput,
    AskLectureResult,
)
from app.pipelines.ai_stream import relay_ai_stream
from app.pipelines.citations import validate_lecture_result
from app.pipelines.registry import Context, JobError, PipelineResult
from app.search.excerpt import format_time
from app.search.retrieve import RetrievedSegment, search_segments

# Excerpts are sent to the model as S1, S2, ...; citations come back with the same refs.
SEGMENT_REF_PREFIX = "S"


def _general_fallback(ctx: Context, ai: AIClient, question: str) -> PipelineResult:
    """Answer from general knowledge when retrieval found nothing in the lectures.

    Args:
        ctx: Pipeline execution context.
        ai: Open AI client.
        question: The student question.

    Returns:
        An unsupported result carrying only ``general_answer``.

    Raises:
        JobError: ``ai_bad_output`` when the model returned no text.
    """
    stream = ai.stream_general_answer(question)
    answer = relay_ai_stream(ctx, stream, AnswerMode.GENERAL, Result).answer.strip()
    if not answer:
        raise JobError(
            FailureReason.AI_BAD_OUTPUT, messages.GENERAL_FALLBACK_EMPTY, retryable=False
        )
    return PipelineResult(
        result=AskLectureResult(supported=False, answer=None, citations=[], general_answer=answer),
        final=AnswerSaved(chars=len(answer), supported=False, citations=0),
    )


def _grounded_answer(
    ctx: Context, ai: AIClient, question: str, hits: list[RetrievedSegment]
) -> PipelineResult:
    """Answer from the retrieved segments and validate the citations.

    Args:
        ctx: Pipeline execution context.
        ai: Open AI client.
        question: The student question.
        hits: Retrieved segments, strongest first.

    Returns:
        The validated result.

    Raises:
        JobError: Validation failed.
    """
    segment_map = {f"{SEGMENT_REF_PREFIX}{i}": seg for i, seg in enumerate(hits, start=1)}
    payload = [
        LectureSegmentInput(
            ref=ref,
            time=format_time(seg.start_sec),
            speaker=seg.speaker,
            text=seg.excerpt,
        )
        for ref, seg in segment_map.items()
    ]
    stream = ai.stream_lecture_answer(question, payload)
    raw = relay_ai_stream(ctx, stream, AnswerMode.LECTURE, LectureResult)
    validated, dropped = validate_lecture_result(raw, segment_map)
    return PipelineResult(
        result=validated,
        final=AnswerSaved(
            chars=len(validated.answer or validated.general_answer or ""),
            supported=validated.supported,
            citations=len(validated.citations),
            quotes_dropped=dropped,
        ),
    )


def ask_lecture(ctx: Context) -> PipelineResult:
    """Answer a course question from its lectures, or from general knowledge when they lack it.

    Developer note: with zero retrieval hits the grounded prompt is skipped entirely and
    the cheaper general endpoint is called, so no tokens are spent on empty context.

    Args:
        ctx: Pipeline execution context; input holds ``question`` and ``lecture_id``.

    Returns:
        The validated answer and ``answer_saved`` final event descriptor.

    Raises:
        JobError: Mapped from AI outages (retryable), contract breaks, bad citations, or timeouts.
    """
    job = AskLectureInput.model_validate(ctx.lease.input)
    question, lecture_id = job.question, job.lecture_id
    course_id = ctx.lease.course_id
    if course_id is None:
        raise JobError(FailureReason.CRASH, messages.QUESTION_JOB_NO_COURSE, retryable=False)
    ai = ctx.make_ai()
    try:
        with Session(ctx.engine) as session:
            hits = search_segments(
                session, course_id, question, lecture_id=lecture_id, ai_client=ai
            )
        ctx.event(SegmentsRetrieved(segments=len(hits), lectures=len({h.lecture_id for h in hits})))
        if not hits:
            return _general_fallback(ctx, ai, question)
        return _grounded_answer(ctx, ai, question, hits)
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
