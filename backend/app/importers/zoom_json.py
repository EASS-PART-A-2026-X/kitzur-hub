"""Parser for the raw Zoom recording-info JSON (``/nws/recording/1.0/play/info/...``).

Whitelist port of Kitzur's ``filterPayload``: only the fields named here are read,
so signed CloudFront URLs, access ids and any field Zoom adds later are dropped
by construction instead of by a blacklist.
"""

import json
import math

from app import messages
from app.importers.common import RawSegment, RawTranscript, TranscriptError
from app.importers.parsing import hms_to_sec, parse_loose_date


def _segment(item: object) -> RawSegment | None:
    """Read one ``transcriptList`` entry, keeping only ts, end_ts, username and text.

    Args:
        item: One list entry of unknown shape.

    Returns:
        A raw segment, or None if the entry lacks text or a valid start time.
    """
    if not isinstance(item, dict) or not isinstance(item.get("text"), str):
        return None
    try:
        start = hms_to_sec(str(item.get("ts", "")))
    except TranscriptError:
        return None
    try:
        end = hms_to_sec(str(item.get("end_ts", item.get("ts"))))
    except TranscriptError:
        end = start
    name = item.get("username") if isinstance(item.get("username"), str) else None
    return RawSegment(start, end, name, item["text"])


def _duration(value: object) -> float | None:
    """Read the recording length, which is optional metadata like the date.

    Args:
        value: The ``duration`` field, of unknown shape.

    Returns:
        Seconds, or None unless it is a finite number.
    """
    if not isinstance(value, int | float):
        return None
    try:
        seconds = float(value)
    except OverflowError:
        return None
    return seconds if math.isfinite(seconds) else None


def parse(text: str) -> RawTranscript:
    """Parse a Zoom recording-info response.

    Args:
        text: File content.

    Returns:
        Raw transcript with topic, date and duration from ``result.meet``.

    Raises:
        TranscriptError: If the JSON is invalid or has no ``result.transcriptList``.
    """
    try:
        payload = json.loads(text)
    except (ValueError, RecursionError) as exc:
        # Besides bad syntax: an integer with thousands of digits, or very deep nesting.
        raise TranscriptError(messages.INVALID_JSON.format(reason=exc)) from None

    result = payload.get("result") if isinstance(payload, dict) else None
    items = result.get("transcriptList") if isinstance(result, dict) else None
    if not isinstance(items, list) or not items:
        raise TranscriptError(messages.ZOOM_NO_TRANSCRIPT)

    meet = result.get("meet") if isinstance(result.get("meet"), dict) else {}
    topic = meet.get("topic") if isinstance(meet.get("topic"), str) else None
    started = meet.get("meetingStartTimeStr")

    return RawTranscript(
        segments=[seg for item in items if (seg := _segment(item)) is not None],
        title=topic,
        held_on=parse_loose_date(started if isinstance(started, str) else None),
        duration_sec=_duration(result.get("duration")),
    )
