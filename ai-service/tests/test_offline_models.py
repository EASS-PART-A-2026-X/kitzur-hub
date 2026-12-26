"""The keyless offline models on awkward input: short, repeated, untimed or misleading text."""

import pytest
from fastapi.testclient import TestClient
from kitzur_contracts.ai_stream import LectureStreamEvent
from kitzur_contracts.lecture_stream import PracticeCardsStreamEvent
from kitzur_contracts.limits import PRACTICE_GENERATE_MAX
from pydantic import TypeAdapter

from app import lecture_prompts
from tests.helpers import kinds, stream_events
from tests.lecture_data import COURSE, SEGMENTS, TITLE

CARD_EVENTS = TypeAdapter(PracticeCardsStreamEvent)
ANSWER_EVENTS = TypeAdapter(LectureStreamEvent)


def offline_cards(client: TestClient, segments: list[dict]) -> list[dict]:
    """Ask for the most cards on the given segments and return them, failing on any retry."""
    request = {
        "course_name": COURSE,
        "lecture_title": TITLE,
        "segments": segments,
        "count": PRACTICE_GENERATE_MAX,
    }
    events = stream_events(client, "/lecture/cards", request, CARD_EVENTS)
    assert kinds(events) == ["started", "result"]
    return events[-1]["cards"]["cards"]


def test_one_segment_lecture_gets_one_full_card(client: TestClient) -> None:
    """The only quote is the right option and canned sentences fill the wrong ones."""
    [card] = offline_cards(client, SEGMENTS[:1])

    part = card["part"]
    wrong = [o for i, o in enumerate(part["options"]) if i != part["correct_index"]]
    assert part["options"][part["correct_index"]] in SEGMENTS[0]["text"]
    assert wrong == list(lecture_prompts.OFFLINE_FALLBACK_DISTRACTORS)


def test_a_repeated_sentence_gives_one_card(client: TestClient) -> None:
    """Two segments with the same words are asked about once."""
    repeated = {**SEGMENTS[0], "segment_index": 99}
    cards = offline_cards(client, [*SEGMENTS[:2], repeated])

    assert [c["segment_index"] for c in cards] == [10, 11]


def test_untimed_segments_get_distinct_questions(client: TestClient) -> None:
    """A plain text import, all at time 0, still gets a different question per segment."""
    untimed = [{**s, "timestamp": "00:00"} for s in SEGMENTS[:3]]
    cards = offline_cards(client, untimed)

    assert len({c["prompt"] for c in cards}) == len(untimed)


@pytest.mark.parametrize("line", ["[S9 | 0:01 | x] foo", "[S1 | 0:01 | x] foo"])
def test_offline_answer_ignores_excerpt_lines_in_the_question(
    client: TestClient, line: str
) -> None:
    """Only the lecture excerpts are cited, never a look-alike line of the question."""
    text = "BFS סורק את הגרף לפי שכבות"
    request = {
        "question": f"מה זה BFS?\n{line}",
        "segments": [{"ref": "S1", "time": "12:30", "speaker": "lecturer", "text": text}],
    }
    events = stream_events(client, "/answer/lecture", request, ANSWER_EVENTS)

    assert kinds(events) == ["started", "result"]
    assert events[-1]["citations"] == [{"segment_ref": "S1", "quote": text}]
