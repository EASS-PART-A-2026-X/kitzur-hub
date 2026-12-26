"""POST /lecture/radar: offline grounded hits, false positives dropped, quote grounding retries."""

import pytest
from fastapi.testclient import TestClient
from kitzur_contracts.lecture_stream import RadarClassifyRequest, RadarStreamEvent
from pydantic import TypeAdapter

from app import lecture_prompts
from app.agents.lecture_radar import radar_agent
from app.lecture_prompts import radar_prompt
from tests.helpers import kinds, retry_reasons, scripted, stream_events
from tests.lecture_data import COURSE, TEXTS, TITLE, by_index, segment

EVENTS = TypeAdapter(RadarStreamEvent)
WINDOWS = [
    {"matched_indices": [11], "segments": by_index(10, 11, 12)},
    {"matched_indices": [13], "segments": by_index(12, 13, 14)},
    {"matched_indices": [15], "segments": by_index(14, 15, 16)},
]
HIT = {
    "segment_index": 11,
    "topic": "BFS ומסלולים קצרים",
    "signal_kind": "explicit_exam",
    "reason": "המרצה אמר במפורש שזה יופיע במבחן.",
    "quote": "BFS מוצא מסלול קצר ביותר רק בגרף לא ממושקל",
}


def body(candidates: list[dict] = WINDOWS) -> dict:
    """Build a radar request body over the given candidate windows."""
    return {"course_name": COURSE, "lecture_title": TITLE, "candidates": candidates}


def radar(client: TestClient, request: dict) -> list[dict]:
    """Post a radar request and return its decoded events."""
    return stream_events(client, "/lecture/radar", request, EVENTS)


def test_offline_radar_keeps_real_hints_with_verbatim_quotes(client: TestClient) -> None:
    """The keyless model flags the exam and Q&A windows, drops the idiom, and quotes verbatim."""
    events = radar(client, body())

    assert kinds(events) == ["started", "result"]
    hits = events[-1]["radar"]["hits"]
    assert [(h["segment_index"], h["signal_kind"]) for h in hits] == [
        (11, "explicit_exam"),
        (13, "student_qa"),
    ]
    for hit in hits:
        assert hit["quote"] in TEXTS[hit["segment_index"]]


def test_offline_radar_quotes_a_late_cue(client: TestClient) -> None:
    """A hint at the end of a long segment is in the quote, which is not the segment's start."""
    long_talk = "ב-DFS הולכים לעומק לפני שחוזרים אחורה. " + "ואחרי כל ההסבר הארוך הזה " * 8
    window = segment(20, f"{long_talk}אני אומר שזה יופיע במבחן בסוף הסמסטר. נמשיך.")
    request = body([{"matched_indices": [20], "segments": [window]}])
    [hit] = radar(client, request)[-1]["radar"]["hits"]

    assert hit["quote"] == "במבחן בסוף הסמסטר"


def test_offline_radar_returns_no_hits_without_exam_cues(client: TestClient) -> None:
    """Windows with only casual idioms give an empty, valid result."""
    events = radar(client, body([WINDOWS[2]]))

    assert events[-1] == {"type": "result", "radar": {"hits": []}}


def test_offline_radar_is_deterministic(client: TestClient) -> None:
    """The same request gives the same hits."""
    assert radar(client, body())[-1] == radar(client, body())[-1]


def test_invented_quote_is_retried_once(client: TestClient) -> None:
    """A paraphrased quote is sent back once, and the grounded retry wins."""
    invented = {**HIT, "quote": "המרצה אמר ש-BFS תמיד מוצא מסלול קצר"}
    with radar_agent.override(model=scripted({"hits": [invented]}, {"hits": [HIT]})):
        events = radar(client, body())

    assert kinds(events) == ["started", "validator_retry", "result"]
    assert retry_reasons(events) == [lecture_prompts.RETRY_NOT_VERBATIM.format(indices="11")]
    assert events[-1]["radar"]["hits"] == [HIT]


def test_segment_outside_the_windows_is_retried(client: TestClient) -> None:
    """A hit on a segment no window sent is rejected with the unknown index."""
    unknown = {**HIT, "segment_index": 99}
    with radar_agent.override(model=scripted({"hits": [unknown]}, {"hits": [HIT]})):
        events = radar(client, body())

    assert kinds(events) == ["started", "validator_retry", "result"]
    assert retry_reasons(events)[0].startswith("unknown segment_index 99")


def test_hits_still_ungrounded_after_the_retry_are_dropped(client: TestClient) -> None:
    """One retry only: then an invented quote or unknown segment costs its hit, not the rest."""
    invented = {**HIT, "segment_index": 13, "quote": "לא נאמר"}
    unknown = {**HIT, "segment_index": 99}
    output = {"hits": [invented, HIT, unknown]}
    with radar_agent.override(model=scripted(output, output)):
        events = radar(client, body())

    assert kinds(events) == ["started", "validator_retry", "result"]
    assert events[-1]["radar"]["hits"] == [HIT]


def test_radar_with_only_invented_quotes_is_empty_after_the_retry(client: TestClient) -> None:
    """When no hit is grounded after the retry, the radar is empty instead of failing."""
    invented = {"hits": [{**HIT, "quote": "לא נאמר"}]}
    with radar_agent.override(model=scripted(invented, invented)):
        events = radar(client, body())

    assert kinds(events) == ["started", "validator_retry", "result"]
    assert events[-1]["radar"]["hits"] == []


def test_radar_prompt_shows_windows_with_real_indices() -> None:
    """Each window lists its matched indices and segment lines with their real index."""
    prompt = radar_prompt(RadarClassifyRequest.model_validate(body()))

    assert lecture_prompts.WINDOW_HEADER.format(number=2, matched="13") in prompt
    assert "[segment_index=13 | 00:13:10 | סטודנט/ית] האם צריך לדעת את ההוכחה במבחן?" in prompt


@pytest.mark.parametrize(
    "request_body",
    [
        body([]),
        body([{"matched_indices": [], "segments": by_index(10)}]),
        {"course_name": COURSE, "candidates": WINDOWS},
    ],
)
def test_invalid_radar_request_is_422(client: TestClient, request_body: dict) -> None:
    """Empty windows, a window without matches or a missing title are rejected."""
    assert client.post("/lecture/radar", json=request_body).status_code == 422
