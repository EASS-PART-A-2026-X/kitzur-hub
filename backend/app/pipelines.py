"""DB-capable job pipeline registry, runtime context, and typed pipeline failures."""

from collections.abc import Callable
from dataclasses import dataclass
from datetime import timedelta
from typing import Any

from sqlalchemy import Engine
from sqlmodel import Session

from app import queue
from app.ai_client import (
    AIClient,
    AIServiceBadOutput,
    AIServiceUnavailable,
    LectureResult,
    Progress,
    Result,
    Started,
    ValidatorRetry,
)
from app.models import JobKind
from app.queue import Clock, Lease, QueueSettings
from app.search import RetrievedSegment, format_time, search_segments

# Mirrors MAX_CITATIONS and QUOTE_MAX in ai-service/app/schemas.py.
MAX_CITATIONS = 3
QUOTE_MAX = 120
QUOTE_TRIM = ".…\"'״׳ "


class JobError(Exception):
    """Typed pipeline error carrying failure reason, message, and retryability."""

    def __init__(self, reason: str, error: str, retryable: bool) -> None:
        """Initialize a pipeline failure.

        Args:
            reason: Machine-readable reason recorded on the job event.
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

    result: dict[str, Any]
    event_type: str
    event_facts: dict[str, Any]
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

    def event(self, type_: str, **facts: Any) -> None:
        """Enforce the per-job timeout, renew the lease, and append a progress event.

        Args:
            type_: Event type string.
            **facts: Measured facts stored on the event.

        Raises:
            JobError: Non-retryable timeout error if elapsed time exceeds
                ``timeout_seconds``.
            LeaseLost: If the worker's lease is no longer active.
        """
        if self.clock() > self.lease.started_at + timedelta(seconds=self.timeout_seconds):
            raise JobError("timeout", "Job timed out", retryable=False)
        queue.event(self.engine, self.lease, type_, self.settings, self.clock, **facts)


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
    ai = ctx.make_ai()
    answer = ""
    try:
        for item in ai.stream_general_answer(ctx.lease.input["question"]):
            match item:
                case Started():
                    ctx.event("ai_request_sent", model=item.model)
                case Progress():
                    ctx.event("chars_received", chars=item.chars)
                case Result():
                    answer = item.answer
    except AIServiceUnavailable as exc:
        raise JobError("ai_unavailable", "AI service unavailable", retryable=True) from exc
    except AIServiceBadOutput as exc:
        raise JobError(
            "ai_bad_output", "AI service returned invalid output", retryable=False
        ) from exc
    finally:
        ai.close()

    return PipelineResult(
        result={"answer": answer},
        event_type="answer_saved",
        event_facts={"chars": len(answer)},
    )


def _clip(text: str) -> str:
    """Shorten text to ``QUOTE_MAX`` characters at a word boundary.

    Args:
        text: Verbatim lecture text.

    Returns:
        The text, or its longest word-aligned prefix that fits.
    """
    if len(text) <= QUOTE_MAX:
        return text
    head = text[:QUOTE_MAX]
    space = head.rfind(" ")
    return head[:space] if space > 0 else head


def grounded_quote(quote: str, excerpt: str) -> str | None:
    """Return the model's quote only if the lecturer really said it.

    Developer note: the chip shows the quote as the lecturer's words, so a paraphrase or an
    invented sentence must never be saved as one. Whitespace, ellipses and quote marks are
    normalized first so a faithful quote with different spacing still counts.

    Args:
        quote: Quote from the model.
        excerpt: Excerpt that was sent to the model for this segment.

    Returns:
        The quote, at most ``QUOTE_MAX`` characters, or None when the excerpt lacks it.
    """
    source = " ".join(excerpt.split()).strip(QUOTE_TRIM)
    cleaned = " ".join(quote.split()).strip(QUOTE_TRIM)
    return _clip(cleaned) if cleaned and cleaned in source else None


def validate_lecture_result(
    raw: LectureResult, segment_map: dict[str, RetrievedSegment]
) -> tuple[dict[str, Any], int]:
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
                "ai_bad_output", "Unsupported answer missing general fallback", retryable=False
            )
        return {
            "supported": False,
            "answer": None,
            "citations": [],
            "general_answer": raw.general_answer.strip(),
        }, 0

    if not (raw.answer and raw.answer.strip()) or not 1 <= len(raw.citations) <= MAX_CITATIONS:
        raise JobError(
            "ai_bad_output", "Supported answer needs text and 1 to 3 citations", retryable=False
        )
    resolved: list[dict[str, Any]] = []
    dropped = 0
    seen: set[tuple[int, int]] = set()
    for citation in raw.citations:
        seg = segment_map.get(citation.segment_ref)
        if seg is None:
            raise JobError(
                "invalid_citation",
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
            {
                "lecture_id": seg.lecture_id,
                "lecture_title": seg.lecture_title,
                "seg_index": seg.seg_index,
                "start_sec": seg.start_sec,
                "end_sec": seg.end_sec,
                "speaker": seg.speaker,
                "quote": quote,
            }
        )
    if not resolved:
        raise JobError(
            "invalid_citation", "No citation quote appears in its excerpt", retryable=False
        )
    return {
        "supported": True,
        "answer": raw.answer.strip(),
        "citations": resolved,
        "general_answer": None,
    }, dropped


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
                ctx.event("ai_request_sent", model=item.model, mode="general")
            case Progress():
                ctx.event("chars_received", chars=item.chars)
            case Result():
                answer = item.answer.strip()
    if not answer:
        raise JobError("ai_bad_output", "General fallback returned no text", retryable=False)
    return PipelineResult(
        result={"supported": False, "answer": None, "citations": [], "general_answer": answer},
        event_type="answer_saved",
        event_facts={"supported": False, "citations": 0, "chars": len(answer)},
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
        {
            "ref": ref,
            "time": format_time(seg.start_sec),
            "speaker": seg.speaker,
            "text": seg.excerpt,
        }
        for ref, seg in segment_map.items()
    ]
    raw: LectureResult | None = None
    for item in ai.stream_lecture_answer(question, payload):
        match item:
            case Started():
                ctx.event("ai_request_sent", model=item.model, mode="lecture")
            case Progress():
                ctx.event("chars_received", chars=item.chars)
            case ValidatorRetry():
                ctx.event("validator_retry", retry=item.retry, reason=item.reason)
            case LectureResult():
                raw = item
    assert raw is not None, "the client raises when a stream ends without a result"
    validated, dropped = validate_lecture_result(raw, segment_map)
    return PipelineResult(
        result=validated,
        event_type="answer_saved",
        event_facts={
            "supported": validated["supported"],
            "citations": len(validated["citations"]),
            "chars": len(validated["answer"] or validated["general_answer"] or ""),
            "quotes_dropped": dropped,
        },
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
    question = ctx.lease.input["question"]
    lecture_id = ctx.lease.input.get("lecture_id")
    course_id = ctx.lease.course_id
    assert course_id is not None
    with Session(ctx.engine) as session:
        hits = search_segments(session, course_id, question, lecture_id=lecture_id)
    ctx.event("segments_retrieved", segments=len(hits), lectures=len({h.lecture_id for h in hits}))

    ai = ctx.make_ai()
    try:
        if not hits:
            return _general_fallback(ctx, ai, question)
        return _grounded_answer(ctx, ai, question, hits)
    except AIServiceUnavailable as exc:
        raise JobError("ai_unavailable", "AI service unavailable", retryable=True) from exc
    except AIServiceBadOutput as exc:
        raise JobError(
            "ai_bad_output", "AI service returned invalid output", retryable=False
        ) from exc
    finally:
        ai.close()


PIPELINES: dict[JobKind, Pipeline] = {
    JobKind.GENERAL_ANSWER: Pipeline(run=general_answer, retry_safe=True, timeout_seconds=120),
    JobKind.ASK_LECTURE: Pipeline(run=ask_lecture, retry_safe=True, timeout_seconds=120),
}
