"""Tests for ProgressThrottle and bounded progress streaming on long agent runs."""

import json

from fastapi.testclient import TestClient
from pydantic_ai import PartDeltaEvent, PartStartEvent
from pydantic_ai.messages import ThinkingPart, ThinkingPartDelta

from app.run_events import (
    PROGRESS_MIN_CHARS,
    PROGRESS_MIN_SECONDS,
    ProgressThrottle,
    received_chars,
)
from tests.test_template_agent import events as template_events


def _chars(raw: str | None) -> int | None:
    """Decode one serialized progress line into its character count."""
    return None if raw is None else json.loads(raw)["chars"]


def test_throttle_emits_first_chunk_then_by_char_threshold_and_flush() -> None:
    """Small chunks coalesce until min_chars is reached, then flush emits the tail once."""
    now = 10.0
    throttle = ProgressThrottle(min_chars=100, min_seconds=5.0, clock=lambda: now)

    assert _chars(throttle.add(0)) is None
    assert _chars(throttle.add(10)) == 10
    assert _chars(throttle.add(40)) is None
    assert _chars(throttle.add(59)) is None
    assert _chars(throttle.add(1)) == 110
    assert _chars(throttle.add(25)) is None
    assert _chars(throttle.flush()) == 135
    assert throttle.flush() is None


def test_throttle_emits_when_time_threshold_elapses() -> None:
    """Slow streams still emit progress once min_seconds passes, renewing the job lease."""
    now = 100.0
    throttle = ProgressThrottle(min_chars=500, min_seconds=0.5, clock=lambda: now)

    assert _chars(throttle.add(5)) == 5
    now += 0.2
    assert _chars(throttle.add(5)) is None
    now += 0.3
    assert _chars(throttle.add(5)) == 15


def test_long_offline_template_stream_bounds_progress_events(client: TestClient) -> None:
    """A multi-kilobyte template stream emits bounded progress instead of one event per chunk."""
    stream = template_events(client)
    progress = [e["chars"] for e in stream if e["type"] == "progress"]

    assert len(progress) > 1
    assert progress == sorted(progress)
    # Without throttling, the ~6.8 KB offline template emits ~170 events (one per 40-char chunk).
    max_expected = (progress[-1] // PROGRESS_MIN_CHARS) + 3
    assert len(progress) <= max_expected
    assert PROGRESS_MIN_SECONDS > 0


def test_received_chars_counts_thinking_parts_and_deltas() -> None:
    """Reasoning streams emit progress while thinking so long chains never trigger read timeouts."""
    assert received_chars(PartStartEvent(index=0, part=ThinkingPart(content="step 1"))) == 6
    assert (
        received_chars(PartDeltaEvent(index=0, delta=ThinkingPartDelta(content_delta=" -> step 2")))
        == 10
    )
    assert received_chars(PartDeltaEvent(index=0, delta=ThinkingPartDelta(content_delta=None))) == 0
