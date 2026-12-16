"""POST /lecture/summary: both request modes offline, and grounding of sections."""

import pytest
from fastapi.testclient import TestClient
from kitzur_contracts.lecture_stream import LectureSummaryRequest, LectureSummaryStreamEvent
from pydantic import TypeAdapter

from app import lecture_prompts, messages
from app.agents.lecture_summary import summary_agent
from app.lecture_prompts import summary_prompt
from tests.helpers import (
    assert_progress_then_result,
    kinds,
    retry_reasons,
    scripted,
    stream_events,
)
from tests.lecture_data import COURSE, SEGMENTS, TEXTS, TITLE, by_index

EVENTS = TypeAdapter(LectureSummaryStreamEvent)
SECTION = {
    "title": "BFS",
    "bullets": ["BFS סורק לפי שכבות."],
    "segment_index": 10,
    "quote": "BFS, שמבקרת בגרף לפי שכבות",
}
DFS_SECTION = {
    "title": "DFS",
    "bullets": ["DFS הולך לעומק."],
    "segment_index": 16,
    "quote": "הולכים לעומק",
}
CHUNKS = [
    {"overview": "סריקה לרוחב.", "sections": [SECTION]},
    {"overview": "סריקה לעומק.", "sections": [DFS_SECTION]},
]
MERGED = {"overview": "סריקות גרפים.", "sections": [SECTION, DFS_SECTION]}


def body(segments: list[dict] | None = None, chunks: list[dict] | None = None) -> dict:
    """Build a summary request body in one mode."""
    return {
        "course_name": COURSE,
        "lecture_title": TITLE,
        "segments": segments or [],
        "chunk_summaries": chunks or [],
    }


def summarize(client: TestClient, request: dict) -> list[dict]:
    """Post a summary request and return its decoded events."""
    return stream_events(client, "/lecture/summary", request, EVENTS)


def test_offline_segments_summary_is_grounded(client: TestClient) -> None:
    """Segments mode: sections open at real segments and quote them verbatim."""
    summary = assert_progress_then_result(summarize(client, body(SEGMENTS)))["summary"]

    assert summary["overview"]
    assert [s["segment_index"] for s in summary["sections"]] == [10, 12, 14, 16]
    for section in summary["sections"]:
        assert section["quote"] in TEXTS[section["segment_index"]]


def test_offline_merge_keeps_chunk_indices_and_quotes(client: TestClient) -> None:
    """Merge mode: the chunk sections come back in order with their own index and quote."""
    summary = summarize(client, body(chunks=CHUNKS))[-1]["summary"]

    assert summary["sections"] == [SECTION, DFS_SECTION]


def test_offline_merge_folds_sections_past_the_cap(client: TestClient) -> None:
    """More chunk sections than the cap are folded into neighbors, never dropped."""
    many = [{"overview": "חלק.", "sections": [SECTION, DFS_SECTION] * 6}] * 2
    summary = summarize(client, body(chunks=many))[-1]["summary"]

    assert len(summary["sections"]) == 12
    assert all(len(s["bullets"]) == 2 for s in summary["sections"])


def test_segments_mode_invented_quote_is_retried(client: TestClient) -> None:
    """A section quote that is not in its segment is sent back once."""
    invented = {"overview": "סיכום.", "sections": [{**SECTION, "quote": "BFS הוא אלגוריתם חמדן"}]}
    with summary_agent.override(
        model=scripted(invented, {"overview": "סיכום.", "sections": [SECTION]})
    ):
        events = summarize(client, body(SEGMENTS))

    assert kinds(events) == ["started", "validator_retry", "result"]
    assert retry_reasons(events) == [lecture_prompts.RETRY_NOT_VERBATIM.format(indices="10")]


def test_merge_mode_rejects_an_index_no_chunk_had(client: TestClient) -> None:
    """Merge mode: a section on a segment no chunk section named is an unknown index."""
    stray = {**MERGED, "sections": [{**SECTION, "segment_index": 11}]}
    with summary_agent.override(model=scripted(stray, MERGED)):
        events = summarize(client, body(chunks=CHUNKS))

    assert kinds(events) == ["started", "validator_retry", "result"]
    assert retry_reasons(events)[0].startswith("unknown segment_index 11")
    assert events[-1]["summary"] == MERGED


def test_merge_mode_rejects_a_quote_no_chunk_had(client: TestClient) -> None:
    """Merge mode: a quote must be copied from a merged chunk section."""
    reworded = {**MERGED, "sections": [{**SECTION, "quote": "BFS סורק לפי שכבות"}]}
    with summary_agent.override(model=scripted(reworded, reworded)):
        events = summarize(client, body(chunks=CHUNKS))

    assert kinds(events) == ["started", "validator_retry", "error"]
    assert events[-1]["detail"] == messages.OUTPUT_VALIDATION_FAILED


def test_summary_prompt_shows_the_mode_section() -> None:
    """Each mode shows only its own section."""
    segments = summary_prompt(LectureSummaryRequest.model_validate(body(by_index(10))))
    chunks = summary_prompt(LectureSummaryRequest.model_validate(body(chunks=CHUNKS)))

    assert lecture_prompts.SEGMENTS_SECTION in segments
    assert lecture_prompts.CHUNKS_SECTION not in segments
    assert lecture_prompts.CHUNKS_SECTION in chunks
    assert lecture_prompts.SEGMENTS_SECTION not in chunks
    assert SECTION["quote"] in chunks


@pytest.mark.parametrize("request_body", [body(), body(SEGMENTS, CHUNKS)])
def test_summary_request_needs_exactly_one_mode(client: TestClient, request_body: dict) -> None:
    """Neither or both modes are rejected before any model runs."""
    assert client.post("/lecture/summary", json=request_body).status_code == 422
