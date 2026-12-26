"""POST /lecture/cards: offline grounded cards, count checks, quote grounding, no repeats."""

import pytest
from fastapi.testclient import TestClient
from kitzur_contracts.card_quality import OFFLINE_CHOICE_OPTIONS, card_flaws
from kitzur_contracts.lecture_stream import PracticeCardsRequest, PracticeCardsStreamEvent
from kitzur_contracts.quotes import normalize_quote
from pydantic import TypeAdapter

from app import lecture_prompts
from app.agents.lecture_cards import cards_agent
from app.lecture_prompts import cards_prompt
from tests.helpers import kinds, retry_reasons, scripted, stream_events
from tests.lecture_data import COURSE, SEGMENTS, TEXTS, TITLE, segment

EVENTS = TypeAdapter(PracticeCardsStreamEvent)
SMALL_TALK = segment(9, "יאללה, אנחנו רקורד. טוב. נעים מאוד. משהו סודי פה? טוב, בהצלחה.")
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


GOOD = [CHOICE, CHOICE_TWO]
INVENTED = {**CHOICE_TWO, "prompt": "מה צריך לזכור?", "quote": "צריך לזכור את כל ההוכחות"}
COUNT = 5


def body(count: int = COUNT) -> dict:
    """Build a cards request body."""
    return {"course_name": COURSE, "lecture_title": TITLE, "segments": SEGMENTS, "count": count}


def cards(client: TestClient, request: dict) -> list[dict]:
    """Post a cards request and return its decoded events."""
    return stream_events(client, "/lecture/cards", request, EVENTS)


def test_offline_cards_follow_requested_count(client: TestClient) -> None:
    """Five choice flashcards on five segments, each asking which real quote was said."""
    result = cards(client, body())[-1]["cards"]["cards"]

    assert len({c["segment_index"] for c in result}) == len(result) == COUNT
    assert {c["part"]["answer_type"] for c in result} == {"choice"}
    for card in result:
        part = card["part"]
        assert card["quote"] in TEXTS[card["segment_index"]]
        assert normalize_quote(part["options"][part["correct_index"]]) == card["quote"]
        flaws = card_flaws(
            card["prompt"], part["options"], card["quote"], TEXTS[card["segment_index"]]
        )
        assert flaws == []


def test_offline_cards_skip_small_talk(client: TestClient) -> None:
    """The opening small talk is never a card."""
    request = {**body(), "segments": [SMALL_TALK, *SEGMENTS]}
    result = cards(client, request)[-1]["cards"]["cards"]

    assert SMALL_TALK["segment_index"] not in {c["segment_index"] for c in result}
    assert not any(o in OFFLINE_CHOICE_OPTIONS for c in result for o in c["part"]["options"])


def test_offline_cards_of_a_short_lecture_never_repeat(client: TestClient) -> None:
    """With two segments there are two different cards, each with a full set of options."""
    result = cards(client, {**body(), "segments": SEGMENTS[:2]})[-1]["cards"]["cards"]

    assert [c["segment_index"] for c in result] == [10, 11]
    assert all(len(c["part"]["options"]) == lecture_prompts.FLASHCARD_OPTIONS for c in result)


def test_grounded_cards_drop_part_grounding(client: TestClient) -> None:
    """A valid choice set passes once, with the model's part grounding removed."""
    with cards_agent.override(model=scripted({"cards": GOOD})):
        events = cards(client, body())

    assert kinds(events) == ["started", "result"]
    assert all(c["part"]["grounding"] is None for c in events[-1]["cards"]["cards"])


def test_invented_card_quote_is_retried(client: TestClient) -> None:
    """A card quoting words its segment does not hold is sent back once."""
    with cards_agent.override(model=scripted({"cards": [CHOICE, INVENTED]}, {"cards": GOOD})):
        events = cards(client, body())

    assert retry_reasons(events) == [lecture_prompts.RETRY_NOT_VERBATIM.format(indices="14")]
    assert len(events[-1]["cards"]["cards"]) == len(GOOD)


def test_misquoted_cards_are_dropped_on_the_last_attempt(client: TestClient) -> None:
    """After the retry, an invented quote and an unknown segment cost only their own cards."""
    unknown = {**CHOICE, "prompt": "שאלה על מקטע שלא נשלח", "segment_index": 99}
    output = {"cards": [INVENTED, unknown, *GOOD]}
    with cards_agent.override(model=scripted(output, output)):
        events = cards(client, body())

    assert kinds(events) == ["started", "validator_retry", "result"]
    assert [c["prompt"] for c in events[-1]["cards"]["cards"]] == [c["prompt"] for c in GOOD]


def test_no_grounded_card_after_the_retry_fails(client: TestClient) -> None:
    """A set with no grounded card left ends in a validation error, never an empty result."""
    output = {"cards": [INVENTED]}
    with cards_agent.override(model=scripted(output, output)):
        events = cards(client, body())

    assert events[-1]["type"] == "error"
    assert events[-1]["code"] == "validation"


def test_repeated_questions_are_dropped(client: TestClient) -> None:
    """The same question in other spacing, case or end marks is kept once."""
    repeat = {**CHOICE, "prompt": "באיזה גרף  bfs מוצא מסלול קצר ביותר"}
    with cards_agent.override(model=scripted({"cards": [CHOICE, repeat, CHOICE_TWO]})):
        events = cards(client, body())

    assert kinds(events) == ["started", "result"]
    assert [c["prompt"] for c in events[-1]["cards"]["cards"]] == [c["prompt"] for c in GOOD]


def test_weak_cards_are_dropped_without_a_retry(client: TestClient) -> None:
    """A placeholder card is dropped when enough good cards remain."""
    placeholder = {
        **CHOICE_TWO,
        "part": {**CHOICE_TWO["part"], "options": list(OFFLINE_CHOICE_OPTIONS)},
    }
    with cards_agent.override(model=scripted({"cards": [*GOOD, placeholder]})):
        events = cards(client, body())

    assert kinds(events) == ["started", "result"]
    assert len(events[-1]["cards"]["cards"]) == len(GOOD)


def test_a_set_without_a_good_card_is_retried(client: TestClient) -> None:
    """Cards on small talk only send the set back once."""
    small_talk = {
        **CHOICE,
        "segment_index": SMALL_TALK["segment_index"],
        "quote": "יאללה, אנחנו רקורד. טוב. נעים מאוד.",
        "part": {**CHOICE["part"], "options": list(OFFLINE_CHOICE_OPTIONS)},
    }
    request = {**body(), "segments": [SMALL_TALK, *SEGMENTS]}
    with cards_agent.override(model=scripted({"cards": [small_talk]}, {"cards": GOOD})):
        events = cards(client, request)

    assert retry_reasons(events) == [lecture_prompts.RETRY_WEAK_CARDS.format(indices="9")]
    assert events[-1]["type"] == "result"


def test_cards_request_needs_segments(client: TestClient) -> None:
    """A request without segments is rejected."""
    request = {key: value for key, value in body().items() if key != "segments"}
    assert client.post("/lecture/cards", json=request).status_code == 422


@pytest.mark.parametrize("extra", ["sections", "radar_hits", "answer_types"])
def test_cards_request_rejects_removed_fields(client: TestClient, extra: str) -> None:
    """The lecture topics, radar hits and answer types are no longer part of the request."""
    assert client.post("/lecture/cards", json={**body(), extra: []}).status_code == 422


def test_set_above_the_count_is_retried_then_cut(client: TestClient) -> None:
    """More cards than requested send the set back once; a second surplus is cut to the count."""
    with cards_agent.override(model=scripted({"cards": GOOD}, {"cards": GOOD})):
        events = cards(client, body(count=1))

    reason = lecture_prompts.RETRY_CARDS_COUNT.format(limit=1, count=len(GOOD))
    assert retry_reasons(events) == [reason]
    assert [c["prompt"] for c in events[-1]["cards"]["cards"]] == [CHOICE["prompt"]]


def test_cards_prompt_states_the_requested_count() -> None:
    """The prompt has the count and the segments, with no answer type choice."""
    prompt = cards_prompt(PracticeCardsRequest.model_validate(body()))

    assert lecture_prompts.PRACTICE_REQUEST_LINE.format(count=COUNT) in prompt
    assert SEGMENTS[0]["text"] in prompt
