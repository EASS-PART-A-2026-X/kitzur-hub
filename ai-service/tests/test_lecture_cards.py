"""POST /lecture/cards: offline grounded cards, count and mix checks, quote grounding."""

import pytest
from fastapi.testclient import TestClient
from kitzur_contracts.card_quality import OFFLINE_CHOICE_OPTIONS, card_flaws
from kitzur_contracts.lecture_stream import PracticeCardsRequest, PracticeCardsStreamEvent
from kitzur_contracts.limits import LECTURE_CARDS_MAX, LECTURE_CARDS_MIN
from kitzur_contracts.quotes import normalize_quote
from pydantic import TypeAdapter

from app import lecture_prompts
from app.agents.lecture_cards import cards_agent
from app.lecture_prompts import cards_prompt
from tests.helpers import kinds, retry_reasons, scripted, stream_events
from tests.lecture_data import COURSE, SEGMENTS, TEXTS, TITLE, segment

EVENTS = TypeAdapter(PracticeCardsStreamEvent)
SMALL_TALK = segment(9, "יאללה, אנחנו רקורד. טוב. נעים מאוד. משהו סודי פה? טוב, בהצלחה.")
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
CHOICE_TWO = {
    "prompt": "מה מייחד את BFS לעומת DFS?",
    "topic": "BFS",
    "segment_index": 14,
    "quote": "את ההוכחה של נכונות BFS צריך לדעת",
    "part": {
        "id": "p1",
        "label": "א",
        "points": 1,
        "answer_type": "choice",
        "options": ["סורק שכבה אחר שכבה", "משתמש במחסנית"],
        "correct_index": 0,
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


def test_offline_cards_are_choice_only_on_flagged_segments(client: TestClient) -> None:
    """Three choice flashcards, radar hits first, each asking which real quote was said."""
    result = cards(client, body([RADAR_HIT]))[-1]["cards"]["cards"]

    assert [c["part"]["answer_type"] for c in result] == ["choice", "choice", "choice"]
    assert [c["segment_index"] for c in result] == [12, 16, 10]
    assert result[0]["topic"] == RADAR_HIT["topic"]
    for card in result:
        part = card["part"]
        assert card["quote"] in TEXTS[card["segment_index"]]
        assert normalize_quote(part["options"][part["correct_index"]]) == card["quote"]
        flaws = card_flaws(
            card["prompt"], part["options"], card["quote"], TEXTS[card["segment_index"]]
        )
        assert flaws == []


def test_offline_cards_skip_small_talk(client: TestClient) -> None:
    """The opening small talk is never a card, even when a summary section starts there."""
    small_talk_summary = {**SUMMARY, "sections": [{**SUMMARY["sections"][0], "segment_index": 9}]}
    request = {**body(), "summary": small_talk_summary, "segments": [SMALL_TALK, *SEGMENTS]}
    result = cards(client, request)[-1]["cards"]["cards"]

    assert SMALL_TALK["segment_index"] not in {c["segment_index"] for c in result}
    assert not any(o in OFFLINE_CHOICE_OPTIONS for c in result for o in c["part"]["options"])


def test_offline_cards_reuse_segments_of_a_short_lecture(client: TestClient) -> None:
    """With two segments the three cards cite them in turn, each with the other as distractor."""
    result = cards(client, {**body(), "segments": SEGMENTS[:2]})[-1]["cards"]["cards"]

    assert [c["segment_index"] for c in result] == [10, 11, 10]
    assert all(len(c["part"]["options"]) == len(SEGMENTS[:2]) for c in result)


def test_grounded_cards_drop_part_grounding(client: TestClient) -> None:
    """A valid choice set passes once, with the model's part grounding removed."""
    with cards_agent.override(model=scripted({"cards": [CHOICE, CHOICE, CHOICE_TWO]})):
        events = cards(client, body())

    assert kinds(events) == ["started", "result"]
    assert all(c["part"]["grounding"] is None for c in events[-1]["cards"]["cards"])


def test_too_few_cards_are_retried(client: TestClient) -> None:
    """Two choice cards break the minimum count and trigger a retry."""
    with cards_agent.override(
        model=scripted({"cards": [CHOICE, CHOICE]}, {"cards": [CHOICE, CHOICE_TWO, CHOICE]})
    ):
        events = cards(client, body())

    assert kinds(events) == ["started", "validator_retry", "result"]
    reason = lecture_prompts.RETRY_CARDS_COUNT.format(
        low=LECTURE_CARDS_MIN, high=LECTURE_CARDS_MAX, count=2
    )
    assert retry_reasons(events) == [reason]


def test_invented_card_quote_is_retried(client: TestClient) -> None:
    """A card quoting words its segment does not hold is sent back once."""
    invented = {**CHOICE_TWO, "quote": "צריך לזכור את כל ההוכחות"}
    with cards_agent.override(
        model=scripted(
            {"cards": [CHOICE, CHOICE, invented]}, {"cards": [CHOICE, CHOICE, CHOICE_TWO]}
        )
    ):
        events = cards(client, body())

    assert retry_reasons(events) == [lecture_prompts.RETRY_NOT_VERBATIM.format(indices="14")]
    assert events[-1]["type"] == "result"


def test_weak_cards_are_dropped_without_a_retry(client: TestClient) -> None:
    """A placeholder card is dropped when three good cards remain."""
    placeholder = {
        **CHOICE_TWO,
        "part": {**CHOICE_TWO["part"], "options": list(OFFLINE_CHOICE_OPTIONS)},
    }
    good = [CHOICE, CHOICE, CHOICE_TWO]
    with cards_agent.override(model=scripted({"cards": [*good, placeholder]})):
        events = cards(client, body())

    assert kinds(events) == ["started", "result"]
    assert len(events[-1]["cards"]["cards"]) == len(good)


def test_too_few_good_cards_are_retried(client: TestClient) -> None:
    """Cards on small talk that leave fewer than three good ones send the set back once."""
    small_talk = {
        **CHOICE,
        "segment_index": SMALL_TALK["segment_index"],
        "quote": "יאללה, אנחנו רקורד. טוב. נעים מאוד.",
        "part": {**CHOICE["part"], "options": list(OFFLINE_CHOICE_OPTIONS)},
    }
    request = {**body(), "segments": [SMALL_TALK, *SEGMENTS]}
    with cards_agent.override(
        model=scripted(
            {"cards": [CHOICE, small_talk, CHOICE_TWO]}, {"cards": [CHOICE, CHOICE, CHOICE_TWO]}
        )
    ):
        events = cards(client, request)

    assert retry_reasons(events) == [lecture_prompts.RETRY_WEAK_CARDS.format(indices="9")]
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
