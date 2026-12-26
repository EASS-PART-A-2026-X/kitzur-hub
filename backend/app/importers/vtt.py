"""Parser for WebVTT captions, including Zoom's transcript download.

Zoom writes cues as ``Speaker Name: text``. A prefix is treated as a speaker
only when it is short, so a sentence that happens to contain a colon stays text.
Other tools use the standard voice tag, ``<v Speaker Name>text</v>``.
"""

import html
import re

from app import messages
from app.importers.common import RawSegment, RawTranscript, TranscriptError
from app.importers.parsing import hms_to_sec

CUE_TIME = re.compile(r"^(?P<start>[\d:.,]+)\s+-->\s+(?P<end>[\d:.,]+)")
SPEAKER = re.compile(r"^(?P<name>[^:]{1,40}):\s+(?P<text>.+)$")
VOICE = re.compile(r"<v(?:\.[^\s<>]*)?\s([^<>]*)>")
# Only the tags WebVTT defines, so code such as "a < b" or "List<int>" stays text.
TAG = re.compile(r"</?(?:c|i|b|u|v|ruby|rt|lang)(?:[.\s][^<>]*)?>|<[\d:.]+>")


def _plain(text: str) -> str:
    """Drop WebVTT tags and decode character references such as ``&amp;``."""
    return html.unescape(TAG.sub("", text)).strip()


def _add_line(cue: list[RawSegment], line: str) -> None:
    """Add one cue line, starting a new segment where a voice tag changes the speaker.

    Args:
        cue: Segments of the current cue, at least one; extended in place.
        line: Cue text as found in the file.
    """
    before, *voices = VOICE.split(line)
    text = _plain(before)
    if not cue[-1].text and not cue[-1].name and (speaker := SPEAKER.match(text)):
        cue[-1].name, text = speaker["name"], speaker["text"]
    cue[-1].text = f"{cue[-1].text} {text}".strip()
    for name, spoken in zip(voices[::2], voices[1::2], strict=True):
        if cue[-1].text:
            cue.append(RawSegment(cue[-1].start_sec, cue[-1].end_sec, None, ""))
        cue[-1].name, cue[-1].text = _plain(name), _plain(spoken)


def parse(text: str) -> RawTranscript:
    """Parse a WebVTT file.

    Args:
        text: File content.

    Returns:
        Raw transcript, one segment per cue and speaker.

    Raises:
        TranscriptError: If the header is missing or there are no cues.
    """
    lines = text.splitlines()
    if not lines or not lines[0].strip().startswith("WEBVTT"):
        raise TranscriptError(messages.VTT_NO_HEADER)

    cues: list[list[RawSegment]] = []
    in_cue = False
    for line in lines[1:]:
        line = line.strip()
        if timing := CUE_TIME.match(line):
            start, end = hms_to_sec(timing["start"]), hms_to_sec(timing["end"])
            cues.append([RawSegment(start, end, None, "")])
            in_cue = True
        elif not line:
            in_cue = False
        elif in_cue:
            _add_line(cues[-1], line)

    if not cues:
        raise TranscriptError(messages.VTT_NO_CUES)
    return RawTranscript(segments=[segment for cue in cues for segment in cue])
