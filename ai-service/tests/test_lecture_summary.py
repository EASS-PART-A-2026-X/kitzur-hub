"""POST /lecture/summary: Kitzur-style sections from one transcript chunk, with no quote retries."""

from fastapi.testclient import TestClient
from kitzur_contracts.lecture_stream import LectureSummaryRequest, LectureSummaryStreamEvent
from pydantic import TypeAdapter

from app import lecture_prompts, summary_prompts
from app.agents.lecture_summary import summary_agent
from app.summary_prompts import summary_prompt
from tests.helpers import assert_progress_then_result, kinds, scripted, stream_events
from tests.lecture_data import COURSE, SEGMENTS, TITLE, by_index

EVENTS = TypeAdapter(LectureSummaryStreamEvent)
SECTION = {
    "title": "BFS",
    "what": "סריקה של הגרף לפי שכבות מהצומת ההתחלתי.",
    "why": "מוצאת מסלול קצר ביותר בגרף לא ממושקל.",
    "how": ["מכניסים את צומת ההתחלה לתור.", "מוציאים צומת ומכניסים את שכניו שלא ביקרנו בהם."],
    "segment_index": 10,
}
# The chunk's share of the lecture's sections in the test requests.
SHARE = 7


def body(segments: list[dict]) -> dict:
    """Build a chunk summary request body."""
    return {
        "course_name": COURSE,
        "lecture_title": TITLE,
        "segments": segments,
        "max_sections": SHARE,
    }


def summarize(client: TestClient, request: dict) -> list[dict]:
    """Post a summary request and return its decoded events."""
    return stream_events(client, "/lecture/summary", request, EVENTS)


def test_summary_returns_kitzur_sections(client: TestClient) -> None:
    """Offline sections explain what, why and how, open at real segments, and carry extras."""
    result = assert_progress_then_result(summarize(client, body(SEGMENTS)))
    sections = result["sections"]["sections"]
    sent = {s["segment_index"] for s in SEGMENTS}

    assert sections
    for section in sections:
        assert section["what"] and section["why"] and section["how"]
        assert section["segment_index"] in sent
    assert sections[0]["example"] is not None
    assert any(section["flow"] is not None for section in sections)
    assert result["sections"]["admin"]
    assert result["sections"]["class_qa"]
    assert result["sections"]["lecturer_notes"]


def test_offline_titles_stay_unique_across_chunks(client: TestClient) -> None:
    """Two chunks of one lecture never share a section title."""
    chunks = [body(SEGMENTS[:3]), body(SEGMENTS[3:])]
    titles = [
        section["title"]
        for chunk in chunks
        for section in summarize(client, chunk)[-1]["sections"]["sections"]
    ]

    assert len(titles) == len(set(titles))


def test_summary_has_no_quote_retry(client: TestClient) -> None:
    """A section on any sent segment is accepted at once: no verbatim-quote validator."""
    reworded = {"sections": [{**SECTION, "what": "ניסוח חופשי שלא מופיע בתמליל."}]}
    with summary_agent.override(model=scripted(reworded)):
        events = summarize(client, body(SEGMENTS))

    assert kinds(events) == ["started", "result"]
    assert events[-1]["sections"]["sections"][0]["what"] == "ניסוח חופשי שלא מופיע בתמליל."


def test_summary_prompt_shows_segments_and_rules() -> None:
    """The prompt lists the chunk's segments; the instructions ask for Kitzur's fields."""
    prompt = summary_prompt(LectureSummaryRequest.model_validate(body(by_index(10, 16))))

    assert lecture_prompts.SEGMENTS_SECTION in prompt
    assert "segment_index=16" in prompt
    for field in ("what", "why", "how", "example", "flow"):
        assert field in summary_prompts.SUMMARY_INSTRUCTIONS


def test_summary_instructions_keep_admin_questions_and_notes() -> None:
    """Logistics, class questions and lecturer tips get their own lists instead of being dropped."""
    for field in ("admin", "class_qa", "lecturer_notes"):
        assert field in summary_prompts.SUMMARY_INSTRUCTIONS
    assert "מלוגיסטיקה" not in summary_prompts.SUMMARY_INSTRUCTIONS


def test_summary_prompt_asks_for_the_chunk_share() -> None:
    """The prompt names the chunk's share and asks to merge close topics past it."""
    prompt = summary_prompt(LectureSummaryRequest.model_validate(body(by_index(10, 16))))

    assert summary_prompts.SECTIONS_SHARE.format(count=SHARE) in prompt


def test_summary_request_needs_a_share(client: TestClient) -> None:
    """A chunk without a share of sections is rejected before any model runs."""
    request = {key: value for key, value in body(SEGMENTS).items() if key != "max_sections"}
    assert client.post("/lecture/summary", json=request).status_code == 422


def test_summary_request_needs_segments(client: TestClient) -> None:
    """An empty chunk is rejected before any model runs."""
    assert client.post("/lecture/summary", json=body([])).status_code == 422
