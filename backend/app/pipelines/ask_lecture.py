"""The ask-the-lecture pipeline: retrieve segments, ask the AI, keep only grounded citations."""

from kitzur_contracts.ai_stream import (
    LectureResult,
    LectureSegmentInput,
    Progress,
    Result,
    Started,
    ValidatorRetry,
)
from kitzur_contracts.enums import AnswerMode
from sqlmodel import Session

from app.ai_client import AIClient, AIServiceBadOutput, AIServiceUnavailable
from app.events import (
    AIRequestSent,
    AnswerSaved,
    CharsReceived,
    FailureReason,
    SegmentsRetrieved,
    ValidatorRetried,
)
from app.job_payloads import (
    AskLectureInput,
    AskLectureResult,
)
from app.pipelines.citations import validate_lecture_result
from app.pipelines.registry import Context, JobError, PipelineResult
from app.search.excerpt import format_time
from app.search.retrieve import RetrievedSegment, search_segments

# Excerpts are sent to the model as S1, S2, ...; citations come back with the same refs.
SEGMENT_REF_PREFIX = "S"
NO_RESULT = "AI stream ended without a result"
NO_COURSE = "Lecture question job has no course"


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
    answer = ""
    for item in ai.stream_general_answer(question):
        match item:
            case Started():
                ctx.event(AIRequestSent(model=item.model, mode=AnswerMode.GENERAL))
            case Progress():
                ctx.event(CharsReceived(chars=item.chars))
            case Result():
                answer = item.answer.strip()
    if not answer:
        raise JobError(
            FailureReason.AI_BAD_OUTPUT, "General fallback returned no text", retryable=False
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
    raw: LectureResult | None = None
    for item in ai.stream_lecture_answer(question, payload):
        match item:
            case Started():
                ctx.event(AIRequestSent(model=item.model, mode=AnswerMode.LECTURE))
            case Progress():
                ctx.event(CharsReceived(chars=item.chars))
            case ValidatorRetry():
                ctx.event(ValidatorRetried(retry=item.retry, reason=item.reason))
            case LectureResult():
                raw = item
    if raw is None:
        # The AI client already raises on a stream without a result; this keeps the type honest.
        raise JobError(FailureReason.AI_BAD_OUTPUT, NO_RESULT, retryable=False)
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
        raise JobError(FailureReason.CRASH, NO_COURSE, retryable=False)
    with Session(ctx.engine) as session:
        hits = search_segments(session, course_id, question, lecture_id=lecture_id)
    ctx.event(SegmentsRetrieved(segments=len(hits), lectures=len({h.lecture_id for h in hits})))

    ai = ctx.make_ai()
    try:
        if not hits:
            return _general_fallback(ctx, ai, question)
        return _grounded_answer(ctx, ai, question, hits)
    except AIServiceUnavailable as exc:
        raise JobError(
            FailureReason.AI_UNAVAILABLE, "AI service unavailable", retryable=True
        ) from exc
    except AIServiceBadOutput as exc:
        raise JobError(
            FailureReason.AI_BAD_OUTPUT, "AI service returned invalid output", retryable=False
        ) from exc
    finally:
        ai.close()
