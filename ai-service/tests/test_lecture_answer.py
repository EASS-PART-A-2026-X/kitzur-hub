"""POST /answer/lecture: the NDJSON contract and citation grounding, run with fake models."""

import json
from collections.abc import AsyncIterator

import pytest
from fastapi.testclient import TestClient
from pydantic import TypeAdapter
from pydantic_ai.messages import ModelMessage
from pydantic_ai.models.function import AgentInfo, DeltaToolCall, DeltaToolCalls, FunctionModel

from app.agents import (
    OFFLINE_UNSUPPORTED_MARKER,
    build_model_settings,
    lecture_agent,
    resolve_model_name,
)
from app.schemas import MAX_SEGMENTS, LectureStreamEvent

EVENTS = TypeAdapter(LectureStreamEvent)
SEGMENTS = [
    {"ref": "S1", "time": "12:30", "speaker": "מרצה", "text": "דוקר מריץ כל שירות בקונטיינר נפרד."},
    {"ref": "S2", "time": "40:05", "speaker": "סטודנט", "text": "אפשר להריץ כמה קונטיינרים יחד?"},
]
SUPPORTED = {
    "supported": True,
    "answer": "דוקר מריץ כל שירות בקונטיינר נפרד.",
    "citations": [{"segment_ref": "S1", "quote": "כל שירות בקונטיינר נפרד"}],
}
HALLUCINATED = {**SUPPORTED, "citations": [{"segment_ref": "S99", "quote": "לא נאמר"}]}


def scripted(*outputs: dict) -> FunctionModel:
    """Build a streaming fake model that returns the given outputs, one per request.

    Args:
        *outputs: The output tool arguments for each successive model request.

    Returns:
        A ``FunctionModel`` that streams each output as several JSON chunks.
    """
    queue = list(outputs)

    async def stream(
        _messages: list[ModelMessage], info: AgentInfo
    ) -> AsyncIterator[DeltaToolCalls]:
        """Stream the next scripted output as output tool call deltas."""
        args = json.dumps(queue.pop(0), ensure_ascii=False)
        yield {0: DeltaToolCall(name=info.output_tools[0].name)}
        for start in range(0, len(args), 10):
            yield {0: DeltaToolCall(json_args=args[start : start + 10])}

    return FunctionModel(stream_function=stream)


def events(client: TestClient, body: dict) -> list[dict]:
    """Post a lecture question and return every stream event, validated against the contract.

    Args:
        client: Test client for the AI service.
        body: The request body.

    Returns:
        The decoded events in stream order.
    """
    response = client.post("/answer/lecture", json=body)
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("application/x-ndjson")
    lines = response.text.splitlines()
    for raw in lines:
        EVENTS.validate_json(raw)
    return [json.loads(raw) for raw in lines]


def ask(question: str = "מה דוקר עושה?") -> dict:
    """Build a valid request body.

    Args:
        question: The student question.

    Returns:
        A request body with the two sample segments.
    """
    return {"question": question, "segments": SEGMENTS}


def test_supported_answer_streams_progress_and_cited_result(client: TestClient) -> None:
    """Started, increasing measured progress, then a result citing a provided segment."""
    with lecture_agent.override(model=scripted(SUPPORTED)):
        stream = events(client, ask())

    assert stream[0] == {"type": "started", "model": "test"}
    progress = [e["chars"] for e in stream[1:-1] if e["type"] == "progress"]
    assert len(progress) > 1
    assert progress == sorted(progress)
    assert stream[-1] == {"type": "result", "general_answer": None, **SUPPORTED}


def test_unsupported_answer_has_general_answer_and_no_citations(client: TestClient) -> None:
    """A question the excerpts do not answer returns only a general answer."""
    leaky = {
        "supported": False,
        "answer": "לא אמור להופיע",
        "citations": [{"segment_ref": "S1", "quote": "דוקר"}],
        "general_answer": "Kubernetes מנהל קונטיינרים על כמה שרתים.",
    }
    with lecture_agent.override(model=scripted(leaky)):
        result = events(client, ask("מה זה Kubernetes?"))[-1]

    assert result == {
        "type": "result",
        "supported": False,
        "answer": None,
        "citations": [],
        "general_answer": leaky["general_answer"],
    }


def test_hallucinated_ref_triggers_one_validator_retry(client: TestClient) -> None:
    """An unknown segment ref is retried once, reported, and the second answer wins."""
    with lecture_agent.override(model=scripted(HALLUCINATED, SUPPORTED)):
        stream = events(client, ask())

    retries = [e for e in stream if e["type"] == "validator_retry"]
    assert [e["retry"] for e in retries] == [1]
    assert "S99" in retries[0]["reason"]
    assert stream[-1]["type"] == "result"
    assert stream[-1]["citations"] == SUPPORTED["citations"]


def test_exhausted_retries_end_with_error_and_no_result(client: TestClient) -> None:
    """Two hallucinated answers exceed retries=1: the stream ends with an error only."""
    with lecture_agent.override(model=scripted(HALLUCINATED, HALLUCINATED)):
        stream = events(client, ask())

    assert stream[-1] == {
        "type": "error",
        "detail": "model output validation failed",
        "code": "validation",
    }
    assert all(e["type"] != "result" for e in stream)


def test_retry_event_is_kept_when_the_retry_call_fails(client: TestClient) -> None:
    """A provider failure on the retry request still reports the retry before the error."""
    calls = 0

    async def stream(
        messages: list[ModelMessage], info: AgentInfo
    ) -> AsyncIterator[DeltaToolCalls]:
        """Return a hallucinated answer, then fail like a provider outage."""
        nonlocal calls
        calls += 1
        if calls > 1:
            raise RuntimeError("provider down")
        async for delta in scripted(HALLUCINATED).stream_function(messages, info):
            yield delta

    with lecture_agent.override(model=FunctionModel(stream_function=stream)):
        stream_events = events(client, ask())

    assert [e["type"] for e in stream_events if e["type"] != "progress"] == [
        "started",
        "validator_retry",
        "error",
    ]
    assert stream_events[-1] == {"type": "error", "detail": "model run failed", "code": "provider"}


def test_offline_default_model_cites_the_first_segment(client: TestClient) -> None:
    """With AI_MODEL=test the built-in demo model passes every validator."""
    result = events(client, ask())[-1]

    assert result["type"] == "result"
    assert result["supported"] is True
    assert result["answer"]
    assert result["general_answer"] is None
    assert result["citations"] == [{"segment_ref": "S1", "quote": SEGMENTS[0]["text"]}]


def test_offline_default_model_can_answer_unsupported(client: TestClient) -> None:
    """The demo marker makes the offline model return a general answer without citations."""
    result = events(client, ask(f"שאלה {OFFLINE_UNSUPPORTED_MARKER}"))[-1]

    assert result["supported"] is False
    assert result["citations"] == []
    assert result["general_answer"]


@pytest.mark.parametrize(
    "body",
    [
        {"question": "", "segments": SEGMENTS},
        {"question": "q", "segments": []},
        {"question": "q", "segments": [SEGMENTS[0], SEGMENTS[0]]},
        {"question": "q", "segments": SEGMENTS, "extra": 1},
        {"question": "q", "segments": [{**SEGMENTS[0], "extra": 1}]},
        {
            "question": "q",
            "segments": [{**SEGMENTS[0], "ref": f"S{i}"} for i in range(MAX_SEGMENTS + 1)],
        },
    ],
    ids=[
        "empty-question",
        "no-segments",
        "duplicate-refs",
        "extra-field",
        "extra-segment-field",
        "too-many",
    ],
)
def test_invalid_request_is_422(client: TestClient, body: dict) -> None:
    """Bad input is rejected before any model run."""
    with lecture_agent.override(model=FunctionModel(lambda *_: pytest.fail("model called"))):
        assert client.post("/answer/lecture", json=body).status_code == 422


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        (None, "test"),
        ("", "test"),
        ("test", "test"),
        ("z-ai/glm-5.3-flash", "openrouter:z-ai/glm-5.3-flash"),
        (" openrouter:z-ai/glm-5.3-flash ", "openrouter:z-ai/glm-5.3-flash"),
        ("openai:gpt-5-mini", "openai:gpt-5-mini"),
    ],
)
def test_resolve_model_name_normalizes_openrouter_slugs(raw: str | None, expected: str) -> None:
    """Bare OpenRouter slugs gain the ``openrouter:`` prefix; explicit providers stay untouched."""
    assert resolve_model_name(raw) == expected


def test_build_model_settings_caps_openrouter_reasoning() -> None:
    """OpenRouter requests cap reasoning effort to low; other models keep plain max_tokens."""
    or_settings = build_model_settings("openrouter:z-ai/glm-5.3-flash", 2000)
    assert or_settings["max_tokens"] == 2000
    assert or_settings.get("openrouter_reasoning") == {"effort": "low"}

    test_settings = build_model_settings("test", 1000)
    assert test_settings == {"max_tokens": 1000}
