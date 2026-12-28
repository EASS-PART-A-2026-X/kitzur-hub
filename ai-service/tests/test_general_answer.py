"""POST /answer/general: the NDJSON contract, run with fake models."""

import json
from contextlib import asynccontextmanager

import pytest
from fastapi.testclient import TestClient
from kitzur_contracts.ai_stream import FailureCode, StreamEvent
from kitzur_contracts.limits import QUESTION_MAX
from pydantic import TypeAdapter
from pydantic_ai.models.function import FunctionModel
from pydantic_ai.models.test import TestModel

from app import messages
from app.agents.general import general_agent
from app.prompts import OFFLINE_GENERAL_ANSWER
from tests.helpers import failing_model

EVENTS = TypeAdapter(StreamEvent)
ANSWER = "רקורסיה היא פונקציה שקוראת לעצמה."


def events(client: TestClient, question: str) -> list[dict]:
    """Post a question and return every stream event, validated against the contract.

    Args:
        client: Test client for the AI service.
        question: The question to send.

    Returns:
        The decoded events in stream order.
    """
    response = client.post("/answer/general", json={"question": question})
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("application/x-ndjson")
    lines = response.text.splitlines()
    for raw in lines:
        EVENTS.validate_json(raw)
    return [json.loads(raw) for raw in lines]


def test_health(client: TestClient) -> None:
    """The service reports it is up."""
    assert client.get("/health").json() == {"status": "ok"}


def test_stream_ends_with_the_answer(client: TestClient) -> None:
    """Started, then measured progress, then the result as the last event."""
    with general_agent.override(model=TestModel(custom_output_text=ANSWER)):
        stream = events(client, "מה זו רקורסיה?")

    assert stream[0] == {"type": "started", "model": "test"}
    assert stream[-1] == {"type": "result", "answer": ANSWER}
    progress = [e["chars"] for e in stream[1:-1]]
    assert progress, "at least one progress event"
    assert progress == sorted(progress)
    assert progress[-1] == len(ANSWER)


def test_offline_answer_is_the_demo_text(client: TestClient) -> None:
    """Without a key the answer says it is a demo, never the test model's default text."""
    stream = events(client, "מי ניצח במונדיאל 2022?")

    assert stream[0] == {"type": "started", "model": "test"}
    assert stream[-1] == {"type": "result", "answer": OFFLINE_GENERAL_ANSWER}


def test_model_failure_is_a_final_error_event(client: TestClient) -> None:
    """A model that fails mid-run ends the stream with a typed provider error, never a result."""
    with general_agent.override(model=failing_model(RuntimeError("provider down"))):
        stream = events(client, "שאלה")

    assert stream[0]["type"] == "started"
    assert stream[-1] == {
        "type": "error",
        "detail": messages.RUN_FAILED,
        "code": FailureCode.PROVIDER,
    }
    assert all(e["type"] != "result" for e in stream)


def test_truncated_general_answer_emits_validation_error(client: TestClient) -> None:
    """A general answer cut off by finish_reason='length' fails instead of saving a fragment."""

    async def stream_cut(*_args: object):
        """Stream one truncated sentence."""
        yield "המשפט נקטע באמצע המי"

    class TruncatedModel(FunctionModel):
        """Fake streaming model whose response ends with finish_reason='length'."""

        @asynccontextmanager
        async def request_stream(self, *args: object, **kwargs: object):
            """Yield the inner streamed response marked truncated by token limit."""
            async with super().request_stream(*args, **kwargs) as response:
                response.finish_reason = "length"
                yield response

    with general_agent.override(model=TruncatedModel(stream_function=stream_cut)):
        stream = events(client, "שאלה")

    assert stream[-1] == {
        "type": "error",
        "detail": messages.ANSWER_TRUNCATED,
        "code": FailureCode.VALIDATION,
    }
    assert all(e["type"] != "result" for e in stream)


@pytest.mark.parametrize(
    "body",
    [
        {"question": ""},
        {"question": "x" * (QUESTION_MAX + 1)},
        {},
        {"question": "q", "extra": 1},
    ],
    ids=["empty", "too-long", "missing", "extra-field"],
)
def test_invalid_request_is_422(client: TestClient, body: dict) -> None:
    """Bad input is rejected before any model run."""
    with general_agent.override(model=FunctionModel(lambda *_: pytest.fail("model called"))):
        assert client.post("/answer/general", json=body).status_code == 422
