"""Offline stream pacing: ``chunked_call`` sleeps between chunks only when configured."""

import asyncio
from collections.abc import Iterator

import pytest
from pydantic_ai.models import ModelRequestParameters
from pydantic_ai.models.function import AgentInfo
from pydantic_ai.tools import ToolDefinition

from app import offline
from app.prompts import OFFLINE_GENERAL_ANSWER
from app.settings import MS_PER_SECOND, Settings, get_settings
from app.streams import general_answer_events


def _agent_info(*, with_output_tool: bool) -> AgentInfo:
    """Build a minimal ``AgentInfo`` with or without an output tool.

    Args:
        with_output_tool: True to include a single output tool, False for prompted text output.

    Returns:
        An ``AgentInfo`` instance suitable for ``chunked_call``.
    """
    tools = [ToolDefinition(name="final_result")] if with_output_tool else []
    return AgentInfo(
        function_tools=[],
        allow_text_output=not with_output_tool,
        output_tools=tools,
        model_settings=None,
        model_request_parameters=ModelRequestParameters(),
        instructions=None,
    )


async def _collect_chunked(args: str, *, with_output_tool: bool) -> list[object]:
    """Drain ``chunked_call`` into a list."""
    info = _agent_info(with_output_tool=with_output_tool)
    return [delta async for delta in offline.chunked_call(args, info)]


@pytest.mark.parametrize("with_output_tool", [False, True], ids=["text", "tool"])
def test_chunked_call_does_not_sleep_when_delay_is_zero(
    monkeypatch: pytest.MonkeyPatch, with_output_tool: bool
) -> None:
    """Default ``offline_stream_delay_ms=0`` yields all chunks without calling ``asyncio.sleep``."""
    sleeps: list[float] = []

    async def fake_sleep(seconds: float) -> None:
        sleeps.append(seconds)

    monkeypatch.setattr(offline, "get_settings", lambda: Settings(offline_stream_delay_ms=0))
    monkeypatch.setattr(offline.asyncio, "sleep", fake_sleep)

    payload = "x" * (offline.OFFLINE_CHUNK_CHARS * 3 + 5)
    deltas = asyncio.run(_collect_chunked(payload, with_output_tool=with_output_tool))

    expected_deltas = 5 if with_output_tool else 4
    assert len(deltas) == expected_deltas
    assert sleeps == []


@pytest.mark.parametrize("with_output_tool", [False, True], ids=["text", "tool"])
def test_chunked_call_sleeps_between_chunks_when_delay_is_positive(
    monkeypatch: pytest.MonkeyPatch, with_output_tool: bool
) -> None:
    """Positive ``offline_stream_delay_ms`` sleeps between yielded chunks, not before the first."""
    sleeps: list[float] = []

    async def fake_sleep(seconds: float) -> None:
        sleeps.append(seconds)

    delay_ms = 90
    monkeypatch.setattr(offline, "get_settings", lambda: Settings(offline_stream_delay_ms=delay_ms))
    monkeypatch.setattr(offline.asyncio, "sleep", fake_sleep)

    payload = "a" * (offline.OFFLINE_CHUNK_CHARS * 3 + 5)
    deltas = asyncio.run(_collect_chunked(payload, with_output_tool=with_output_tool))

    expected_deltas = 5 if with_output_tool else 4
    assert len(deltas) == expected_deltas
    assert sleeps == [delay_ms / MS_PER_SECOND] * 3


@pytest.fixture
def paced_settings(monkeypatch: pytest.MonkeyPatch) -> Iterator[Settings]:
    """Yield process settings with a delay, then forget them.

    Developer note: Pydantic AI groups text that arrives within 0.1 s into one delta, so a
    shorter delay would hide a second wait per delta.
    """
    monkeypatch.setenv("OFFLINE_STREAM_DELAY_MS", "150")
    get_settings.cache_clear()
    yield get_settings()
    get_settings.cache_clear()


def test_general_answer_is_paced_once(
    monkeypatch: pytest.MonkeyPatch, paced_settings: Settings
) -> None:
    """A general answer waits once between two chunks, not once per layer."""
    delay = paced_settings.offline_stream_delay_ms / MS_PER_SECOND
    sleeps: list[float] = []
    real_sleep = asyncio.sleep

    async def recorded_sleep(seconds: float) -> None:
        """Record the wait, then really wait."""
        sleeps.append(seconds)
        await real_sleep(seconds)

    monkeypatch.setattr(asyncio, "sleep", recorded_sleep)

    async def drain() -> None:
        """Read the whole stream."""
        async for _ in general_answer_events("BFS?"):
            pass

    asyncio.run(drain())
    chunks = -(-len(OFFLINE_GENERAL_ANSWER) // offline.OFFLINE_CHUNK_CHARS)
    assert sleeps.count(delay) == chunks - 1
