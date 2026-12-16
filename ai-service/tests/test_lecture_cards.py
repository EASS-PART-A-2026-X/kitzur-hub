"""POST /lecture/cards: offline grounded cards, count and mix checks, quote grounding."""

import pytest
from fastapi.testclient import TestClient
from kitzur_contracts.lecture_stream import PracticeCardsRequest, PracticeCardsStreamEvent
from kitzur_contracts.limits import LECTURE_CARDS_MAX, LECTURE_CARDS_MIN
from pydantic import TypeAdapter

from app import lecture_prompts
from app.agents.lecture_cards import cards_agent
from app.lecture_prompts import cards_prompt
from tests.helpers import kinds, retry_reasons, scripted, stream_events
from tests.lecture_data import COURSE, SEGMENTS, TEXTS, TITLE

EVENTS = TypeAdapter(PracticeCardsStreamEvent)
SUMMARY = {
    "overview": "סריקות גרפים.",
    "sections": [
        {
            "title": "DFS",
            "bullets": ["DFS הולך לעומק."],
            "segment_index": 16,
            "quote": "הולכים לעומק",
        }
    ],
}
RADAR_HIT = {
    "segment_index": 12,
    "topic": "BFS בגרף ממושקל",
    "signal_kind": "common_trap",
    "reason": "טעות נפוצה במבחנים.",
    "quote": "טעות נפוצה היא להפעיל BFS",
}
CHOICE = {
    "prompt": "באיזה גרף BFS מוצא מסלול קצר ביותר?",
    "topic": "BFS",
    "segment_index": 11,
    "quote": "BFS מוצא מסלול קצר ביותר רק בגרף לא ממושקל",
    "part": {
        "id": "p1",
        "label": "א",
        "points": 10,
        "answer_type": "choice",
        "options": ["גרף לא ממושקל", "גרף ממושקל"],
        "correct_index": 0,
        "grounding": {"segment_index": 11, "quote": "קצר ביותר"},
    },
}
RUBRIC = {
    "prompt": "הוכיחו את נכונות BFS.",
    "topic": "BFS",
    "segment_index": 14,
    "quote": "את ההוכחה של נכונות BFS צריך לדעת",
    "part": {
        "id": "p1",
        "label": "א",
        "points": 10,
        "answer_type": "rubric",
        "model_solution": "באינדוקציה על השכבות.",
        "rubric": [{"id": "r1", "text": "אינדוקציה", "points": 10}],
    },
}


def body(radar_hits: list[dict] | None = None) -> dict:
    """Build a cards request body."""
    return {
        "course_name": COURSE,
        "lecture_title": TITLE,
        "summary": SUMMARY,
        "segments": SEGMENTS,
        "radar_hits": radar_hits or [],
    }


def cards(client: TestClient, request: dict) -> list[dict]:
    """Post a cards request and return its decoded events."""
    return stream_events(client, "/lecture/cards", request, EVENTS)


def test_offline_cards_mix_types_on_flagged_segments(client: TestClient) -> None:
    """Two choice cards and one rubric card, radar hits first, each quoting its segment."""
    result = cards(client, body([RADAR_HIT]))[-1]["cards"]["cards"]

    assert [c["part"]["answer_type"] for c in result] == ["choice", "choice", "rubric"]
    assert [c["segment_index"] for c in result] == [12, 16, 10]
    assert result[0]["topic"] == RADAR_HIT["topic"]
    for card in result:
        assert card["quote"] in TEXTS[card["segment_index"]]
        assert card["quote"] in card["prompt"]


def test_offline_cards_reuse_segments_of_a_short_lecture(client: TestClient) -> None:
    """With a single segment the three cards all cite it."""
    result = cards(client, {**body(), "segments": SEGMENTS[:1]})[-1]["cards"]["cards"]

    assert {c["segment_index"] for c in result} == {10}


def test_grounded_cards_drop_part_grounding(client: TestClient) -> None:
    """A valid mixed set passes once, with the model's part grounding removed."""
    with cards_agent.override(model=scripted({"cards": [CHOICE, CHOICE, RUBRIC]})):
        events = cards(client, body())

    assert kinds(events) == ["started", "result"]
    assert all(c["part"]["grounding"] is None for c in events[-1]["cards"]["cards"])


def test_too_few_or_unmixed_cards_are_retried(client: TestClient) -> None:
    """Two choice cards break both the count and the mix; the retry fixes both."""
    with cards_agent.override(
        model=scripted({"cards": [CHOICE, CHOICE]}, {"cards": [CHOICE, RUBRIC, CHOICE]})
    ):
        events = cards(client, body())

    assert kinds(events) == ["started", "validator_retry", "result"]
    reason = lecture_prompts.RETRY_REASON_SEPARATOR.join(
        [
            lecture_prompts.RETRY_CARDS_COUNT.format(
                low=LECTURE_CARDS_MIN, high=LECTURE_CARDS_MAX, count=2
            ),
            lecture_prompts.RETRY_CARDS_MIX,
        ]
    )
    assert retry_reasons(events) == [reason]


def test_invented_card_quote_is_retried(client: TestClient) -> None:
    """A card quoting words its segment does not hold is sent back once."""
    invented = {**RUBRIC, "quote": "צריך לזכור את כל ההוכחות"}
    with cards_agent.override(
        model=scripted({"cards": [CHOICE, CHOICE, invented]}, {"cards": [CHOICE, CHOICE, RUBRIC]})
    ):
        events = cards(client, body())

    assert retry_reasons(events) == [lecture_prompts.RETRY_NOT_VERBATIM.format(indices="14")]
    assert events[-1]["type"] == "result"


def test_cards_prompt_lists_radar_hits_only_when_sent() -> None:
    """The radar section appears with the hits and is left out without them."""
    with_hits = cards_prompt(PracticeCardsRequest.model_validate(body([RADAR_HIT])))
    without = cards_prompt(PracticeCardsRequest.model_validate(body()))

    assert lecture_prompts.RADAR_HITS_SECTION in with_hits
    assert RADAR_HIT["quote"] in with_hits
    assert lecture_prompts.RADAR_HITS_SECTION not in without


@pytest.mark.parametrize("field", ["segments", "summary"])
def test_cards_request_needs_segments_and_summary(client: TestClient, field: str) -> None:
    """A request without segments or without a summary is rejected."""
    request = {key: value for key, value in body().items() if key != field}
    assert client.post("/lecture/cards", json=request).status_code == 422
