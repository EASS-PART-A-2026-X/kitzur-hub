"""POST /templates/extract: the NDJSON contract and template validation, run with fake models."""

import json
from collections.abc import AsyncIterator

from fastapi.testclient import TestClient
from kitzur_contracts.template_stream import TemplateExtractRequest, TemplateStreamEvent
from kitzur_contracts.templates import SolverKind, template_leaf_parts, template_total_points
from pydantic import TypeAdapter
from pydantic_ai.messages import ModelMessage
from pydantic_ai.models.function import AgentInfo, DeltaToolCall, DeltaToolCalls, FunctionModel

from app import messages
from app.agents.template import template_agent
from app.offline import OFFLINE_TEMPLATE_ARGS
from app.prompts import template_prompt

EVENTS = TypeAdapter(TemplateStreamEvent)
CHUNK = 50
VALID = json.loads(OFFLINE_TEMPLATE_ARGS)
# Points the questions can earn before the cap: 30 + 25 + 20 + 30.
DEMO_TOTAL = 105
DEMO_CAP = 100
DEMO_DURATION = 120
DEMO_SOLVERS = {
    SolverKind.KNAPSACK_01_VALUE,
    SolverKind.KNAPSACK_01_ITEMS,
    SolverKind.HUFFMAN_AVG_BITS,
    SolverKind.MST_EDGE_THRESHOLD,
    SolverKind.PRIM_ORDER,
    SolverKind.KMP_PREFIX,
}
# A cap above the 105 points the questions add up to breaks the contract.
BROKEN = {**VALID, "cap_points": 200}
BODY = {
    "course_name": "אלגוריתמים 1",
    "exams": [
        {
            "material_id": 3,
            "filename": "2026-b-a.txt",
            "exam_year": 2026,
            "exam_term": "sem_b_moed_a",
            "weight": 1.0,
            "text": "שאלה 1 (30 נקודות): תרמיל",
        },
        {"material_id": 2, "filename": "old.txt", "weight": 0.5, "text": "שאלה 1: גרפים"},
    ],
}


def scripted(*outputs: dict) -> FunctionModel:
    """Build a streaming fake model that returns the given outputs, one per request.

    Args:
        *outputs: The output tool arguments for each successive model request.

    Returns:
        A ``FunctionModel`` that streams each output in chunks.
    """
    queue = list(outputs)

    async def stream(
        _messages: list[ModelMessage], info: AgentInfo
    ) -> AsyncIterator[DeltaToolCalls]:
        """Stream the next scripted output as output tool call deltas."""
        args = json.dumps(queue.pop(0), ensure_ascii=False)
        yield {0: DeltaToolCall(name=info.output_tools[0].name)}
        for start in range(0, len(args), CHUNK):
            yield {0: DeltaToolCall(json_args=args[start : start + CHUNK])}

    return FunctionModel(stream_function=stream)


def events(client: TestClient, body: dict = BODY) -> list[dict]:
    """Post an extraction request and return every stream event, validated against the contract.

    Args:
        client: Test client for the AI service.
        body: The request body.

    Returns:
        The decoded events in stream order.
    """
    response = client.post("/templates/extract", json=body)
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("application/x-ndjson")
    lines = response.text.splitlines()
    for raw in lines:
        EVENTS.validate_json(raw)
    return [json.loads(raw) for raw in lines]


def test_offline_model_streams_the_demo_template(client: TestClient) -> None:
    """Started, increasing progress, then the 4-question Algorithms 1 template."""
    stream = events(client)

    assert stream[0] == {"type": "started", "model": "test"}
    progress = [e["chars"] for e in stream[1:-1] if e["type"] == "progress"]
    assert len(progress) > 1
    assert progress == sorted(progress)
    assert {e["type"] for e in stream[1:-1]} == {"progress"}
    result = EVENTS.validate_python(stream[-1])
    spec = result.template
    assert [q.id for q in spec.questions] == ["q1", "q2", "q3", "q4"]
    assert spec.duration_minutes == DEMO_DURATION
    assert spec.cap_points == DEMO_CAP
    assert template_total_points(spec) == DEMO_TOTAL
    assert spec.questions[1].shares_stimulus_with == "q1"
    assert [q.choose_k for q in spec.questions] == [None, None, 2, 2]
    leaves = [leaf for q in spec.questions for leaf in template_leaf_parts(q.parts)]
    assert {leaf.solver_kind for leaf in leaves} - {SolverKind.NONE} == DEMO_SOLVERS


def test_broken_template_triggers_one_validator_retry(client: TestClient) -> None:
    """A template the contract rejects is retried once, reported, and the second one wins."""
    with template_agent.override(model=scripted(BROKEN, VALID)):
        stream = events(client)

    retries = [e for e in stream if e["type"] == "validator_retry"]
    assert [e["retry"] for e in retries] == [1]
    assert retries[0]["reason"] == (
        "Value error, cap_points 200.0 is above the template's total points 105.0"
    )
    assert stream[-1] == {"type": "result", "template": VALID}


def test_exhausted_retries_end_with_a_validation_error(client: TestClient) -> None:
    """Three broken templates exceed retries=2: two retry events, then a validation error."""
    with template_agent.override(model=scripted(BROKEN, BROKEN, BROKEN)):
        stream = events(client)

    assert [e["type"] for e in stream if e["type"] != "progress"] == [
        "started",
        "validator_retry",
        "validator_retry",
        "error",
    ]
    assert stream[-1] == {
        "type": "error",
        "detail": messages.OUTPUT_VALIDATION_FAILED,
        "code": "validation",
    }


def test_model_failure_is_a_provider_error(client: TestClient) -> None:
    """A model or network fault ends the stream with a retryable provider error."""

    async def stream(
        _messages: list[ModelMessage], _info: AgentInfo
    ) -> AsyncIterator[DeltaToolCalls]:
        """Fail like a provider outage."""
        raise RuntimeError("provider down")
        yield {}

    with template_agent.override(model=FunctionModel(stream_function=stream)):
        stream_events = events(client)

    assert [e["type"] for e in stream_events] == ["started", "error"]
    assert stream_events[-1] == {"type": "error", "detail": messages.RUN_FAILED, "code": "provider"}


def test_prompt_lists_exams_newest_first_with_weights() -> None:
    """Each exam gets a header with its recency and weight, in request order."""
    prompt = template_prompt(TemplateExtractRequest.model_validate(BODY))

    assert prompt.startswith("קורס: אלגוריתמים 1\n\n")
    newest = prompt.index("מבחן 1: 2026-b-a.txt | שנה: 2026 | מועד: sem_b_moed_a | משקל: 1.0")
    older = prompt.index("מבחן 2: old.txt | שנה: לא ידוע | מועד: לא ידוע | משקל: 0.5")
    assert newest < older


def test_empty_exam_list_is_422(client: TestClient) -> None:
    """A request without past exams is rejected before any model call."""
    response = client.post("/templates/extract", json={**BODY, "exams": []})

    assert response.status_code == 422
