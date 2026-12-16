"""The question agent's prompted JSON output: each rejection is one retry, never zero or two."""

from fastapi.testclient import TestClient
from kitzur_contracts.enums import FailureCode
from pydantic_ai import PromptedOutput
from pydantic_ai.exceptions import OutputTokenLimitExceeded

from app import messages
from app.agents.exam_generate import generate_agent
from app.run_events import failure_event
from tests.helpers import kinds, scripted
from tests.test_exam_agents import NO_SOLVERS, VALID, body, generate

NOT_JSON = "הנה השאלה: {"
# The contract rejects it: a draft without its parts.
NO_PARTS = {key: value for key, value in VALID.items() if key != "parts"}
# The contract accepts it, the template check does not: q1 is not a choose-k question.
WRONG_CHOOSE_K = {**VALID, "choose_k": 1}


def retries(events: list[dict]) -> list[dict]:
    """Return the ``validator_retry`` events of a stream."""
    return [event for event in events if event["type"] == "validator_retry"]


def test_generate_agent_uses_prompted_output() -> None:
    """The question agent reads its draft from text, not from an output tool call."""
    assert isinstance(generate_agent.output_type, PromptedOutput)


def test_non_json_output_is_one_retry(client: TestClient) -> None:
    """Text that is not JSON is sent back once with the parse error, and the retry wins."""
    with generate_agent.override(model=scripted(NOT_JSON, VALID)):
        events = generate(client, body("q1"))

    assert kinds(events) == ["started", "validator_retry", "result"]
    assert retries(events)[0]["reason"].startswith("Invalid JSON")
    assert events[-1]["draft"] == VALID


def test_schema_invalid_output_is_one_retry(client: TestClient) -> None:
    """JSON the contract rejects is sent back once, naming the missing field."""
    with generate_agent.override(model=scripted(NO_PARTS, VALID)):
        events = generate(client, body("q1"))

    assert kinds(events) == ["started", "validator_retry", "result"]
    assert retries(events)[0]["reason"].startswith("parts: ")
    assert events[-1]["draft"] == VALID


def test_validator_retry_is_counted_once(client: TestClient) -> None:
    """A template check rejection is reported by the validator only, not again by the run."""
    with generate_agent.override(model=scripted(WRONG_CHOOSE_K, VALID)):
        events = generate(client, body("q1"))

    assert kinds(events) == ["started", "validator_retry", "result"]
    assert retries(events)[0]["retry"] == 1
    assert retries(events)[0]["reason"].startswith("choose_k must be None")


def test_mixed_rejections_exhaust_the_retries(client: TestClient) -> None:
    """Three rejected outputs of every kind give two retries, then a validation error."""
    with generate_agent.override(model=scripted(NOT_JSON, NO_SOLVERS, NO_PARTS)):
        events = generate(client, body("q1"))

    assert kinds(events) == ["started", "validator_retry", "validator_retry", "error"]
    assert [event["retry"] for event in retries(events)] == [1, 2]
    assert events[-1] == {
        "type": "error",
        "detail": messages.OUTPUT_VALIDATION_FAILED,
        "code": "validation",
    }


def test_output_token_limit_is_validation_failure() -> None:
    """Exceeding max_tokens is a validation error so a mock exam drops one question, not the job."""
    event = failure_event(OutputTokenLimitExceeded("Model token limit (12000) exceeded"))
    assert event.code is FailureCode.VALIDATION
    assert event.detail == messages.OUTPUT_VALIDATION_FAILED
