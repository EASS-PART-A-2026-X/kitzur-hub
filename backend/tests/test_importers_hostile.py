"""Transcript files with unusual or malformed content: tags, titles, numbers and huge input."""

import json

import pytest
from fastapi.testclient import TestClient
from kitzur_contracts.enums import SpeakerRole

from app.importers import TranscriptError, import_transcript
from app.importers.vtt import parse as parse_vtt

LONG_NUMBER = "9" * 400
TOO_LONG_NUMBER = "9" * 5000


def zoom(
    text: str = '"שלום"', ts: str = '"00:01"', duration: str = "60", topic: str = '"א"'
) -> str:
    """Build a Zoom JSON file from raw JSON values."""
    item = f'{{"ts": {ts}, "username": "Tamar", "text": {text}}}'
    meet = f'{{"topic": {topic}}}'
    return f'{{"result": {{"meet": {meet}, "duration": {duration}, "transcriptList": [{item}]}}}}'


def cue(*lines: str) -> str:
    """Build a WebVTT file with one cue."""
    return "\n".join(["WEBVTT", "", "00:01.000 --> 00:02.000", *lines])


def test_vtt_voice_tags_are_speakers() -> None:
    """A voice tag names the speaker, and the name never reaches the stored transcript."""
    data = cue("<v.loud Dana Levi>hello &amp; <i>bye</i></v>").encode()
    transcript = import_transcript("a.vtt", data)[1]
    assert [(s.speaker, s.text) for s in transcript.segments] == [
        (SpeakerRole.LECTURER, "hello & bye")
    ]


def test_vtt_cue_with_two_voices_is_two_segments() -> None:
    """Each voice in a cue keeps its own text, also when it continues on the next line."""
    segments = parse_vtt(cue("<v Dana>one", "two</v>", "<v Gil>three</v>")).segments
    assert [(s.name, s.text) for s in segments] == [("Dana", "one two"), ("Gil", "three")]


def test_vtt_keeps_code_that_looks_like_a_tag() -> None:
    """Only WebVTT's own tags are dropped."""
    text = "if a < b and c > d use List<int>"
    assert parse_vtt(cue(text)).segments[0].text == text


@pytest.mark.parametrize(
    ("name", "title"),
    [
        ("Dr. Cohen 3.txt", "Dr. Cohen 3"),
        ("1. intro.txt", "1. intro"),
        ("lecture.v2.transcript.txt", "lecture.v2"),
        (" .txt", "שיעור ללא שם"),
        ("א" * 300 + ".txt", "א" * 200),
    ],
)
def test_fallback_title_drops_only_known_suffixes(name: str, title: str) -> None:
    """Dots inside a file name stay in the title, and a blank name gets a default."""
    assert import_transcript(name, b"text")[1].title == title


@pytest.mark.parametrize(
    ("name", "content"),
    [
        ("text.json", zoom(text='"\\ud83d"')),
        ("topic.json", zoom(topic='"\\ud83d"')),
        ("nan-time.json", zoom(ts='"nan:00"')),
        ("infinite-time.json", zoom(ts='"inf:00"')),
        ("digits.json", zoom(duration=TOO_LONG_NUMBER)),
        ("nested.json", "[" * 200_000),
        ("hours.vtt", f"WEBVTT\n\n{LONG_NUMBER}:00:00 --> {LONG_NUMBER}:00:01\nhello"),
        ("hours.md", f"**[{LONG_NUMBER}:00:00] Dana:** hello"),
    ],
)
def test_malformed_upload_is_422(
    client: TestClient, course_id: int, name: str, content: str
) -> None:
    """Values that cannot be stored are refused with a message, never a server error."""
    files = {"file": (name, content.encode())}
    response = client.post(f"/courses/{course_id}/lectures/import", files=files)
    assert response.status_code == 422


@pytest.mark.parametrize("duration", ["NaN", "Infinity", "1e999", LONG_NUMBER])
def test_unusable_zoom_duration_is_ignored(duration: str) -> None:
    """The length is optional, so a bad one falls back to the last segment's end."""
    transcript = import_transcript("a.json", zoom(duration=duration).encode())[1]
    assert transcript.duration_sec == 1


def test_block_pattern_is_linear_on_spaces() -> None:
    """A long run of spaces after the time does not hang the parser."""
    line = "**[0:00]" + " " * 200_000 + "x"
    with pytest.raises(TranscriptError):
        import_transcript("a.md", line.encode())


def test_zoom_helper_builds_valid_json() -> None:
    """The file builder's defaults are a usable transcript."""
    assert json.loads(zoom())
    assert import_transcript("a.json", zoom().encode())[1].title == "א"
