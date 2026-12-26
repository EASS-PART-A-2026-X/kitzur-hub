"""The ready answers of the demo lectures: which request each file answers, and how cards rotate."""

import json
from collections import Counter
from pathlib import Path

import pytest
from kitzur_contracts.lecture_analysis import (
    LectureTasksDraft,
    PracticeCardsDraft,
    RadarClassifyDraft,
)
from kitzur_contracts.lecture_stream import (
    LectureSummaryRequest,
    LectureTasksRequest,
    PracticeCardsRequest,
    RadarClassifyRequest,
    SummaryOverviewRequest,
)
from kitzur_contracts.lecture_summary import ChunkSectionsDraft, SummaryOverviewDraft
from pydantic import BaseModel

from app import recorded_files
from app.recorded import RUN_REQUEST, recorded_or
from tests.lecture_data import COURSE, SEGMENTS, TITLE

OUTPUTS: dict[str, type[BaseModel]] = {
    LectureSummaryRequest.__name__: ChunkSectionsDraft,
    LectureTasksRequest.__name__: LectureTasksDraft,
    PracticeCardsRequest.__name__: PracticeCardsDraft,
    RadarClassifyRequest.__name__: RadarClassifyDraft,
    SummaryOverviewRequest.__name__: SummaryOverviewDraft,
}
RECORDINGS = sorted(recorded_files.RECORDINGS_DIR.glob("*/*.json"))
# The placeholder the anonymizer leaves in transcripts; a student should never read it.
NAME_PLACEHOLDER = "[שם]"
DEMO_OUTPUT = "demo"
POOL_SEGMENTS = SEGMENTS[:3]


def cards_request(count: int, segments: list[dict] = SEGMENTS) -> PracticeCardsRequest:
    """Build a cards request for the sample lecture."""
    return PracticeCardsRequest.model_validate(
        {
            "course_name": COURSE,
            "lecture_title": TITLE,
            "segments": segments,
            "count": count,
        }
    )


def card(segment: dict) -> dict:
    """Build a card that quotes a whole segment."""
    return {
        "prompt": f"שאלה {segment['segment_index']}",
        "topic": "גרפים",
        "segment_index": segment["segment_index"],
        "quote": segment["text"],
        "part": {
            "id": "p1",
            "label": "א",
            "points": 1,
            "answer_type": "choice",
            "options": ["א", "ב"],
            "correct_index": 0,
        },
    }


@pytest.fixture
def pool(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Serve a pool of three cards for the sample lecture from a temporary folder."""
    monkeypatch.setattr(recorded_files, "RECORDINGS_DIR", tmp_path)
    monkeypatch.setattr(recorded_files, "_served", Counter())
    path = tmp_path / recorded_files.recording_name(cards_request(1))
    path.parent.mkdir()
    cards = [card(segment) for segment in POOL_SEGMENTS]
    path.write_text(json.dumps({"cards": cards}), encoding="utf-8")


def picked(request: PracticeCardsRequest) -> list[int]:
    """Return the segments of the cards a request gets."""
    found = recorded_files.find_recording(request)
    assert found is not None
    return [c.segment_index for c in PracticeCardsDraft.model_validate_json(found).cards]


@pytest.mark.parametrize("path", RECORDINGS, ids=lambda p: f"{p.parent.name}-{p.stem}")
def test_every_recording_is_a_valid_output(path: Path) -> None:
    """A recording parses as its agent's output and shows no anonymizer placeholder."""
    text = path.read_text(encoding="utf-8")
    OUTPUTS[path.parent.name].model_validate_json(text)
    assert NAME_PLACEHOLDER not in text


@pytest.mark.usefixtures("pool")
def test_practice_clicks_rotate_through_the_pool() -> None:
    """Each request continues where the last one ended and wraps around."""
    assert [picked(cards_request(2)), picked(cards_request(2))] == [[10, 11], [12, 10]]


@pytest.mark.usefixtures("pool")
def test_only_cards_quoting_the_sent_segments_are_used() -> None:
    """A card about a part the request does not carry is left out; none left means no recording."""
    assert picked(cards_request(3, SEGMENTS[1:])) == [11, 12]
    assert recorded_files.find_recording(cards_request(3, SEGMENTS[3:])) is None


@pytest.mark.usefixtures("pool")
def test_a_request_without_a_recording_gets_the_demo_output() -> None:
    """The recording wins when there is one; an uploaded lecture falls back to the demo."""
    build = recorded_or(lambda _messages: DEMO_OUTPUT)
    assert build([]) == DEMO_OUTPUT
    unknown = cards_request(1).model_copy(update={"lecture_title": "הרצאה שהועלתה"})
    for request, is_demo in ((cards_request(1), False), (unknown, True)):
        token = RUN_REQUEST.set(request)
        try:
            assert (build([]) == DEMO_OUTPUT) is is_demo
        finally:
            RUN_REQUEST.reset(token)
