"""POST /lecture/cards: offline grounded cards, count and mix checks, quote grounding."""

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
SECTIONS = [{"title": "DFS", "what": "DFS הולך לעומק לפני שחוזר.", "segment_index": 16}]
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


# The fewest cards a set may have: the two sample cards, repeated.
ENOUGH = [CHOICE, CHOICE_TWO] * (LECTURE_CARDS_MIN // 2)


def body(radar_hits: list[dict] | None = None) -> dict:
    """Build a cards request body."""
    return {
        "course_name": COURSE,
        "lecture_title": TITLE,
        "sections": SECTIONS,
        "segments": SEGMENTS,
        "radar_hits": radar_hits or [],
    }


def cards(client: TestClient, request: dict) -> list[dict]:
    """Post a cards request and return its decoded events."""
    return stream_events(client, "/lecture/cards", request, EVENTS)


def test_offline_cards_are_choice_only_on_flagged_segments(client: TestClient) -> None:
    """Six choice flashcards, radar hits first, each asking which real quote was said."""
    result = cards(client, body([RADAR_HIT]))[-1]["cards"]["cards"]

    assert len(result) == LECTURE_CARDS_MIN
    assert {c["part"]["answer_type"] for c in result} == {"choice"}
    assert [c["segment_index"] for c in result][:3] == [12, 16, 10]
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
    small_talk_sections = [{**SECTIONS[0], "segment_index": 9}]
    request = {**body(), "sections": small_talk_sections, "segments": [SMALL_TALK, *SEGMENTS]}
    result = cards(client, request)[-1]["cards"]["cards"]

    assert SMALL_TALK["segment_index"] not in {c["segment_index"] for c in result}
    assert not any(o in OFFLINE_CHOICE_OPTIONS for c in result for o in c["part"]["options"])


def test_offline_cards_reuse_segments_of_a_short_lecture(client: TestClient) -> None:
    """With two segments the cards cite them in turn, each with the other as distractor."""
    result = cards(client, {**body(), "segments": SEGMENTS[:2]})[-1]["cards"]["cards"]

    assert [c["segment_index"] for c in result] == [10, 11] * (LECTURE_CARDS_MIN // 2)
    assert all(len(c["part"]["options"]) == len(SEGMENTS[:2]) for c in result)


def test_grounded_cards_drop_part_grounding(client: TestClient) -> None:
    """A valid choice set passes once, with the model's part grounding removed."""
    with cards_agent.override(model=scripted({"cards": ENOUGH})):
        events = cards(client, body())

    assert kinds(events) == ["started", "result"]
    assert all(c["part"]["grounding"] is None for c in events[-1]["cards"]["cards"])


def test_too_few_cards_are_retried(client: TestClient) -> None:
    """Two choice cards break the minimum count and trigger a retry."""
    with cards_agent.override(model=scripted({"cards": [CHOICE, CHOICE]}, {"cards": ENOUGH})):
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
        model=scripted({"cards": [*ENOUGH[:-1], invented]}, {"cards": ENOUGH})
    ):
        events = cards(client, body())

    assert retry_reasons(events) == [lecture_prompts.RETRY_NOT_VERBATIM.format(indices="14")]
    assert events[-1]["type"] == "result"


def test_weak_cards_are_dropped_without_a_retry(client: TestClient) -> None:
    """A placeholder card is dropped when enough good cards remain."""
    placeholder = {
        **CHOICE_TWO,
        "part": {**CHOICE_TWO["part"], "options": list(OFFLINE_CHOICE_OPTIONS)},
    }
    good = ENOUGH
    with cards_agent.override(model=scripted({"cards": [*good, placeholder]})):
        events = cards(client, body())

    assert kinds(events) == ["started", "result"]
    assert len(events[-1]["cards"]["cards"]) == len(good)


def test_too_few_good_cards_are_retried(client: TestClient) -> None:
    """Cards on small talk that leave too few good ones send the set back once."""
    small_talk = {
        **CHOICE,
        "segment_index": SMALL_TALK["segment_index"],
        "quote": "יאללה, אנחנו רקורד. טוב. נעים מאוד.",
        "part": {**CHOICE["part"], "options": list(OFFLINE_CHOICE_OPTIONS)},
    }
    request = {**body(), "segments": [SMALL_TALK, *SEGMENTS]}
    with cards_agent.override(
        model=scripted({"cards": [*ENOUGH[:-1], small_talk]}, {"cards": ENOUGH})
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


def test_cards_request_needs_segments(client: TestClient) -> None:
    """A request without segments is rejected."""
    request = {key: value for key, value in body().items() if key != "segments"}
    assert client.post("/lecture/cards", json=request).status_code == 422


def test_cards_request_uses_compact_sections(client: TestClient) -> None:
    """A full summary is no longer accepted; the prompt shows each section's title and what."""
    full = {**body(), "summary": {"overview": "x", "sections": []}}
    assert client.post("/lecture/cards", json=full).status_code == 422
    prompt = cards_prompt(PracticeCardsRequest.model_validate(body()))
    assert SECTIONS[0]["what"] in prompt


def test_offline_cards_follow_requested_count(client: TestClient) -> None:
    """An on-demand request for five cards streams five grounded choice cards."""
    request = {**body([RADAR_HIT]), "count": 5, "answer_types": ["choice", "final"]}
    events = cards(client, request)
    result = events[-1]["cards"]["cards"]

    assert kinds(events) == ["started", "result"]
    assert len(result) == request["count"]
    for card in result:
        assert card["quote"] in TEXTS[card["segment_index"]]


def test_offline_cards_cycle_segments_up_to_the_count(client: TestClient) -> None:
    """More cards than segments cite the segments in turn."""
    count = 7
    request = {**body(), "segments": SEGMENTS[:2], "count": count}
    result = cards(client, request)[-1]["cards"]["cards"]

    assert [c["segment_index"] for c in result] == ([10, 11] * count)[:count]


def test_on_demand_set_may_be_smaller_than_the_lecture_minimum(client: TestClient) -> None:
    """With a count, two good cards pass without a retry."""
    with cards_agent.override(model=scripted({"cards": [CHOICE, CHOICE_TWO]})):
        events = cards(client, {**body(), "count": 5})

    assert kinds(events) == ["started", "result"]
    assert len(events[-1]["cards"]["cards"]) == 2


def test_on_demand_set_above_the_count_is_retried(client: TestClient) -> None:
    """More cards than requested send the set back with the requested range."""
    with cards_agent.override(model=scripted({"cards": ENOUGH}, {"cards": [CHOICE]})):
        events = cards(client, {**body(), "count": 2})

    reason = lecture_prompts.RETRY_CARDS_COUNT.format(low=1, high=2, count=len(ENOUGH))
    assert retry_reasons(events) == [reason]
    assert events[-1]["type"] == "result"


def test_cards_prompt_lists_the_practice_request_only_with_a_count() -> None:
    """The count and answer types appear only for an on-demand request."""
    on_demand = PracticeCardsRequest.model_validate(
        {**body(), "count": 5, "answer_types": ["choice", "final"]}
    )

    assert lecture_prompts.PRACTICE_REQUEST_SECTION in cards_prompt(on_demand)
    assert "final" in cards_prompt(on_demand)
    default = cards_prompt(PracticeCardsRequest.model_validate(body()))
    assert lecture_prompts.PRACTICE_REQUEST_SECTION not in default
