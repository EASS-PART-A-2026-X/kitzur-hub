"""POST /lecture/summary/overview: one overview paragraph and a glossary over all sections."""

from fastapi.testclient import TestClient
from kitzur_contracts.lecture_stream import SummaryOverviewRequest, SummaryOverviewStreamEvent
from pydantic import TypeAdapter

from app import summary_prompts
from app.agents.lecture_overview import overview_agent
from app.summary_prompts import overview_prompt
from tests.helpers import assert_progress_then_result, kinds, scripted, stream_events
from tests.lecture_data import COURSE, TITLE

EVENTS = TypeAdapter(SummaryOverviewStreamEvent)
SECTIONS = [
    {
        "title": "BFS",
        "what": "סריקה לפי שכבות.",
        "why": "מסלול קצר ביותר בגרף לא ממושקל.",
        "how": ["תור של צמתים."],
        "segment_index": 10,
    },
    {
        "title": "DFS",
        "what": "סריקה לעומק.",
        "why": "בסיס למיון טופולוגי.",
        "how": ["מחסנית או רקורסיה."],
        "segment_index": 16,
    },
]


def body() -> dict:
    """Build an overview request body."""
    return {"course_name": COURSE, "lecture_title": TITLE, "sections": SECTIONS}


def test_overview_returns_overview_and_glossary(client: TestClient) -> None:
    """Offline: an overview naming the lecture and a glossary entry per section title."""
    result = assert_progress_then_result(
        stream_events(client, "/lecture/summary/overview", body(), EVENTS)
    )
    overview = result["overview"]

    assert TITLE in overview["overview"]
    assert [term["term"] for term in overview["glossary"]] == ["BFS", "DFS"]


def test_overview_takes_the_model_output_as_is(client: TestClient) -> None:
    """A live model's overview and glossary pass through with no validator retry."""
    written = {"overview": "סקירה של סריקות גרפים.", "glossary": []}
    with overview_agent.override(model=scripted(written)):
        events = stream_events(client, "/lecture/summary/overview", body(), EVENTS)

    assert kinds(events) == ["started", "result"]
    assert events[-1]["overview"] == written


def test_overview_prompt_lists_section_titles() -> None:
    """The prompt carries every section, and the instructions ask for a glossary."""
    prompt = overview_prompt(SummaryOverviewRequest.model_validate(body()))

    assert summary_prompts.SECTIONS_SECTION in prompt
    assert "BFS" in prompt and "DFS" in prompt
    assert "glossary" in summary_prompts.OVERVIEW_INSTRUCTIONS
