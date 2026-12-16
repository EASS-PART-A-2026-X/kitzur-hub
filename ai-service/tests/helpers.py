"""Shared test helpers: scripted streaming models, NDJSON stream decoding and a custom template."""

import json
from collections.abc import AsyncIterator

from fastapi.testclient import TestClient
from pydantic import TypeAdapter
from pydantic_ai.messages import ModelMessage
from pydantic_ai.models.function import AgentInfo, DeltaToolCall, DeltaToolCalls, FunctionModel

CHUNK = 50
# A non-demo template question: choice, a non-solver final, BFS and DFS solver parts, a rubric.
CUSTOM = {
    "id": "x7",
    "topic": "גרפים: סריקות",
    "choose_k": 2,
    "parts": [
        {"id": "c1", "label": "א", "points": 7, "pattern": "בחירה", "answer_type": "choice"},
        {
            "id": "c2",
            "label": "ב",
            "points": 4.5,
            "pattern": "מספר",
            "answer_type": "final",
            "final_format": "number",
        },
        {
            "id": "c3",
            "label": "ג",
            "points": 12,
            "pattern": "סריקות",
            "sub_parts": [
                {
                    "id": "c3x",
                    "label": "1",
                    "points": 6,
                    "pattern": "BFS",
                    "answer_type": "final",
                    "final_format": "sequence",
                    "solver_kind": "bfs_order",
                },
                {
                    "id": "c3y",
                    "label": "2",
                    "points": 6,
                    "pattern": "DFS",
                    "answer_type": "final",
                    "final_format": "sequence",
                    "solver_kind": "dfs_order",
                },
            ],
        },
        {"id": "c4", "label": "ד", "points": 5, "pattern": "הוכחה", "answer_type": "rubric"},
    ],
}


def scripted(*outputs: dict | str, chunk: int = CHUNK) -> FunctionModel:
    """Build a streaming fake model that returns the given outputs, one per request.

    Developer note: a ``ToolOutput`` agent gets an output tool call, a ``PromptedOutput`` agent
    (no output tools) gets plain text. A ``str`` output is sent as is, to script broken JSON.

    Args:
        *outputs: The output for each successive model request, as a dict or raw text.
        chunk: Characters per streamed piece of the output.

    Returns:
        A ``FunctionModel`` that streams each output in chunks.
    """
    queue = list(outputs)

    async def stream(
        _messages: list[ModelMessage], info: AgentInfo
    ) -> AsyncIterator[str | DeltaToolCalls]:
        """Stream the next scripted output as output tool call deltas or text pieces."""
        output = queue.pop(0)
        args = output if isinstance(output, str) else json.dumps(output, ensure_ascii=False)
        pieces = [args[start : start + chunk] for start in range(0, len(args), chunk)]
        if not info.output_tools:
            for piece in pieces:
                yield piece
            return
        yield {0: DeltaToolCall(name=info.output_tools[0].name)}
        for piece in pieces:
            yield {0: DeltaToolCall(json_args=piece)}

    return FunctionModel(stream_function=stream)


def failing_model(error: Exception) -> FunctionModel:
    """Build a streaming fake model whose every request raises ``error``.

    Args:
        error: The exception to raise, such as a provider outage.

    Returns:
        A ``FunctionModel`` that fails before streaming anything.
    """

    async def stream(
        _messages: list[ModelMessage], _info: AgentInfo
    ) -> AsyncIterator[DeltaToolCalls]:
        """Fail like the given provider fault."""
        raise error
        yield {}

    return FunctionModel(stream_function=stream)


def stream_events(client: TestClient, path: str, body: dict, adapter: TypeAdapter) -> list[dict]:
    """Post a request and return every stream event, validated against the contract.

    Args:
        client: Test client for the AI service.
        path: The endpoint.
        body: The request body.
        adapter: The stream event union of the endpoint.

    Returns:
        The decoded events in stream order.
    """
    response = client.post(path, json=body)
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("application/x-ndjson")
    lines = response.text.splitlines()
    for raw in lines:
        adapter.validate_json(raw)
    return [json.loads(raw) for raw in lines]


def kinds(events: list[dict]) -> list[str]:
    """Return the event types without the progress events.

    Args:
        events: Decoded stream events.

    Returns:
        The other event types in order.
    """
    return [event["type"] for event in events if event["type"] != "progress"]


def assert_progress_then_result(events: list[dict]) -> dict:
    """Check ``started``, increasing ``progress`` events, then ``result``; return the result.

    Args:
        events: Decoded stream events.

    Returns:
        The result event.
    """
    assert events[0] == {"type": "started", "model": "test"}
    progress = [event["chars"] for event in events[1:-1]]
    assert {event["type"] for event in events[1:-1]} == {"progress"}
    assert len(progress) > 1
    assert progress == sorted(progress)
    assert events[-1]["type"] == "result"
    return events[-1]


def retry_reasons(events: list[dict]) -> list[str]:
    """Return the reasons of the ``validator_retry`` events of a stream.

    Args:
        events: Decoded stream events.

    Returns:
        The retry reasons in order.
    """
    return [event["reason"] for event in events if event["type"] == "validator_retry"]
