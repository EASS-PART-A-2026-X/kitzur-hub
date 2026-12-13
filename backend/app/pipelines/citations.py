"""Checking a lecture answer's citations against the segments it was given."""

from kitzur_contracts.ai_stream import (
    LectureResult,
)
from kitzur_contracts.limits import MAX_CITATIONS
from kitzur_contracts.quotes import grounded_quote

from app.events import (
    FailureReason,
)
from app.job_payloads import (
    AskLectureResult,
    CitationPublic,
)
from app.pipelines.registry import JobError
from app.search.retrieve import RetrievedSegment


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
            f"Supported answer needs text and 1 to {MAX_CITATIONS} citations",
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
                speaker=seg.speaker,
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
