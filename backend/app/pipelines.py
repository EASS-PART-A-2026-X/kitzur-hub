"""DB-capable job pipeline registry, runtime context, and typed pipeline failures."""

from collections.abc import Callable
from dataclasses import dataclass
from datetime import timedelta
from typing import Any

from kitzur_contracts.ai_stream import (
    LectureResult,
    LectureSegmentInput,
    Progress,
    Result,
    Started,
    ValidatorRetry,
)
from kitzur_contracts.enums import AnswerMode, SpeakerRole
from kitzur_contracts.limits import MAX_CITATIONS
from kitzur_contracts.quotes import grounded_quote
from sqlalchemy import Engine
from sqlmodel import Session

from app import queue
from app.ai_client import AIClient, AIServiceBadOutput, AIServiceUnavailable
from app.events import (
    AIRequestSent,
    AnswerSaved,
    CharsReceived,
    FailureReason,
    JobEventData,
    SegmentsRetrieved,
    ValidatorRetried,
)
from app.job_payloads import (
    AskLectureInput,
    AskLectureResult,
    CitationPublic,
    GeneralAnswerInput,
    GeneralAnswerResult,
)
from app.models import JobKind, Speaker
from app.queue import Clock, Lease, QueueSettings
from app.search import RetrievedSegment, format_time, search_segments


class JobError(Exception):
    """Typed pipeline error carrying failure reason, message, and retryability."""

    def __init__(self, reason: FailureReason, error: str, retryable: bool) -> None:
        """Initialize a pipeline failure.

        Args:
            reason: Why the attempt failed; recorded on the job event.
            error: Human-readable message stored on the job row if terminal.
            retryable: Whether the failure is transient and eligible for retry.
        """
        super().__init__(error)
        self.reason = reason
        self.error = error
        self.retryable = retryable


@dataclass(frozen=True)
class PipelineResult:
    """Result returned by a pipeline for fenced completion in ``app.queue``."""

    result: GeneralAnswerResult | AskLectureResult
    final: AnswerSaved
    on_commit: Callable[[Session], dict[str, Any] | None] | None = None


@dataclass(frozen=True)
class Context:
    """Execution context passed to each pipeline run."""

    engine: Engine
    lease: Lease
    make_ai: Callable[[], AIClient]
    settings: QueueSettings
    clock: Clock
    timeout_seconds: int

    def event(self, data: JobEventData) -> None:
        """Enforce the per-job timeout, renew the lease, and append a progress event.

        Args:
            data: The event and its measured facts.

        Raises:
            JobError: Non-retryable timeout error if elapsed time exceeds
                ``timeout_seconds``.
            LeaseLost: If the worker's lease is no longer active.
        """
        if self.clock() > self.lease.started_at + timedelta(seconds=self.timeout_seconds):
            raise JobError(FailureReason.TIMEOUT, "Job timed out", retryable=False)
        queue.event(self.engine, self.lease, data, self.settings, self.clock)


@dataclass(frozen=True)
class Pipeline:
    """Pipeline metadata and runner registered per ``JobKind``."""

    run: Callable[[Context], PipelineResult]
    retry_safe: bool
    timeout_seconds: int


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
            FailureReason.AI_UNAVAILABLE, "AI service unavailable", retryable=True
        ) from exc
    except AIServiceBadOutput as exc:
        raise JobError(
            FailureReason.AI_BAD_OUTPUT, "AI service returned invalid output", retryable=False
        ) from exc
    finally:
        ai.close()

    return PipelineResult(
        result=GeneralAnswerResult(answer=answer),
        final=AnswerSaved(chars=len(answer)),
    )


def validate_lecture_result(
    raw: LectureResult, segment_map: dict[str, RetrievedSegment]
) -> tuple[AskLectureResult, int]:
    """Check a grounded answer against the retrieved segments and resolve its citations.

    Developer note: the AI service validates citations too, but this is the source of
    truth. A model that invents a segment ref, or attaches citations to an answer it
    says the lectures do not support, must never reach the saved result. A citation whose
    quote is not in its excerpt is dropped and counted, since the answer it backs may be
    invented; with none left the answer is rejected.

    Args:
        raw: The model's final result.
        segment_map: Segments sent to the model, by their opaque ref (``S1``...).

    Returns:
        The job result (``supported``, ``answer``, resolved ``citations``,
        ``general_answer``) and the number of citations dropped for an invented quote.

    Raises:
        JobError: ``ai_bad_output`` for a malformed result, ``invalid_citation`` for a ref
            that was never sent or when no quote is grounded. Neither is retryable.
    """
    if not raw.supported:
        if not (raw.general_answer and raw.general_answer.strip()):
            raise JobError(
                FailureReason.AI_BAD_OUTPUT,
                "Unsupported answer missing general fallback",
                retryable=False,
            )
        return AskLectureResult(
            supported=False, answer=None, citations=[], general_answer=raw.general_answer.strip()
        ), 0

    if not (raw.answer and raw.answer.strip()) or not 1 <= len(raw.citations) <= MAX_CITATIONS:
        raise JobError(
            FailureReason.AI_BAD_OUTPUT,
            "Supported answer needs text and 1 to 3 citations",
            retryable=False,
        )
    resolved: list[CitationPublic] = []
    dropped = 0
    seen: set[tuple[int, int]] = set()
    for citation in raw.citations:
        seg = segment_map.get(citation.segment_ref)
        if seg is None:
            raise JobError(
                FailureReason.INVALID_CITATION,
                f"Citation references unknown segment {citation.segment_ref!r}",
                retryable=False,
            )
        key = (seg.lecture_id, seg.seg_index)
        if key in seen:
            continue
        seen.add(key)
        quote = grounded_quote(citation.quote, seg.excerpt)
        if quote is None:
            dropped += 1
            continue
        resolved.append(
            CitationPublic(
                lecture_id=seg.lecture_id,
                lecture_title=seg.lecture_title,
                seg_index=seg.seg_index,
                start_sec=seg.start_sec,
                end_sec=seg.end_sec,
                # Temporary until segments store roles (R1 task 7).
                speaker=SpeakerRole[Speaker(seg.speaker).name],
                quote=quote,
            )
        )
    if not resolved:
        raise JobError(
            FailureReason.INVALID_CITATION,
            "No citation quote appears in its excerpt",
            retryable=False,
        )
    return AskLectureResult(
        supported=True, answer=raw.answer.strip(), citations=resolved, general_answer=None
    ), dropped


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
    segment_map = {f"S{i}": seg for i, seg in enumerate(hits, start=1)}
    payload = [
        LectureSegmentInput(
            ref=ref,
            time=format_time(seg.start_sec),
            # Temporary until segments store roles (R1 task 7).
            speaker=SpeakerRole[Speaker(seg.speaker).name],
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
    assert raw is not None, "the client raises when a stream ends without a result"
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
    assert course_id is not None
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


PIPELINES: dict[JobKind, Pipeline] = {
    JobKind.GENERAL_ANSWER: Pipeline(run=general_answer, retry_safe=True, timeout_seconds=120),
    JobKind.ASK_LECTURE: Pipeline(run=ask_lecture, retry_safe=True, timeout_seconds=120),
}
