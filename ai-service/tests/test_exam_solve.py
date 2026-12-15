"""POST /exams/solve-parts: the NDJSON contract, answer checks and offline agreement."""

import pytest
from fastapi.testclient import TestClient
from kitzur_contracts.exam_stream import GenerateQuestionRequest, SolvePartsStreamEvent
from kitzur_contracts.mock_exams import SolvePartsDraft
from kitzur_contracts.questions import AnswerType, leaf_parts, public_part
from kitzur_contracts.templates import SolverKind, template_leaf_parts
from pydantic import TypeAdapter

from app import messages
from app.agents.exam_solve import solve_agent
from app.offline_exam_data import OFFLINE_EXAMS
from app.offline_exam_drafts import offline_draft
from tests.helpers import (
    CUSTOM,
    assert_progress_then_result,
    failing_model,
    kinds,
    scripted,
    stream_events,
)

EVENTS = TypeAdapter(SolvePartsStreamEvent)
PATH = "/exams/solve-parts"


def part(part_id: str, answer_type: str, **extra: object) -> dict:
    """Build a public part.

    Args:
        part_id: The part id.
        answer_type: Its answer type.
        **extra: Options or a final format.

    Returns:
        The part as JSON.
    """
    return {"id": part_id, "label": "א", "points": 5, "answer_type": answer_type, **extra}


PARTS = [
    part("p1", "choice", options=["נכון", "לא נכון", "תלוי"]),
    part("p2", "final", final_format="number"),
    {
        "id": "p3",
        "label": "ג",
        "points": 10,
        "sub_parts": [
            part("p3a", "final", final_format="sequence"),
            part("p3b", "final", final_format="edge_list"),
            part("p3c", "final", final_format="exact_string"),
        ],
    },
    part("p4", "rubric"),
]
TARGETS = ["p1", "p2", "p3a", "p3b", "p3c"]
BODY = {"course_name": "קורס", "prompt": "שאלה", "parts": PARTS, "target_part_ids": TARGETS}
VALID = {
    "answers": [
        {"part_id": "p1", "answer_type": "choice", "chosen_index": 1},
        {"part_id": "p2", "answer_type": "final", "final_key": {"format": "number", "value": 3}},
    ]
}
TWO_TARGETS = {**BODY, "target_part_ids": ["p1", "p2"]}
# The contract accepts it; the target check does not: p2 is missing.
MISSING = {"answers": VALID["answers"][:1]}
# The contract accepts it; the part check does not: p1 has only three options.
BAD_INDEX = {"answers": [{**VALID["answers"][0], "chosen_index": 3}, VALID["answers"][1]]}
# The contract accepts it; the part check does not: p2 takes a number, not a sequence.
BAD_FORMAT = {
    "answers": [
        VALID["answers"][0],
        {
            "part_id": "p2",
            "answer_type": "final",
            "final_key": {"format": "sequence", "items": ["3"]},
        },
    ]
}


def solve(client: TestClient, request: dict) -> list[dict]:
    """Post a solve request and return its decoded events."""
    return stream_events(client, PATH, request, EVENTS)


def test_offline_model_answers_every_target_part(client: TestClient) -> None:
    """Choice parts get the first option, final parts the generic key of their format."""
    result = assert_progress_then_result(solve(client, BODY))
    solution = SolvePartsDraft.model_validate(result["solution"])

    assert [answer.part_id for answer in solution.answers] == TARGETS
    choice, *finals = solution.answers
    assert choice.answer_type == AnswerType.CHOICE
    assert choice.chosen_index == 0
    formats = ["number", "sequence", "edge_list", "exact_string"]
    assert [answer.final_key for answer in finals] == [
        OFFLINE_EXAMS.final_keys[name] for name in formats
    ]


def test_offline_double_solve_agrees_with_the_generic_draft(client: TestClient) -> None:
    """Solving a generic draft's non-solver parts without keys gives back its own keys."""
    request = GenerateQuestionRequest(course_name="קורס", template_question=CUSTOM)
    draft = offline_draft(request)
    solver_parts = {
        leaf.id
        for leaf in template_leaf_parts(request.template_question.parts)
        if leaf.solver_kind != SolverKind.NONE
    }
    targets = [
        leaf
        for leaf in leaf_parts(draft.parts)
        if leaf.answer_type != AnswerType.RUBRIC and leaf.id not in solver_parts
    ]
    body = {
        "course_name": "קורס",
        "prompt": draft.prompt,
        "parts": [public_part(p).model_dump(mode="json") for p in draft.parts],
        "target_part_ids": [leaf.id for leaf in targets],
    }
    solution = SolvePartsDraft.model_validate(
        assert_progress_then_result(solve(client, body))["solution"]
    )

    answers = {answer.part_id: answer for answer in solution.answers}
    for leaf in targets:
        answer = answers[leaf.id]
        if leaf.answer_type == AnswerType.CHOICE:
            assert answer.chosen_index == leaf.correct_index
        else:
            assert answer.final_key == leaf.final_key


@pytest.mark.parametrize(
    ("broken", "reason"),
    [
        (MISSING, "answer exactly the target parts ['p1', 'p2']; you answered ['p1']"),
        (BAD_INDEX, "part p1: chosen_index must be below 3"),
        (BAD_FORMAT, "part p2: final_key must be in the number format"),
    ],
)
def test_bad_answers_trigger_one_validator_retry(
    client: TestClient, broken: dict, reason: str
) -> None:
    """Answers that miss a target or do not fit a part are sent back once with the reason."""
    with solve_agent.override(model=scripted(broken, VALID)):
        events = solve(client, TWO_TARGETS)

    assert kinds(events) == ["started", "validator_retry", "result"]
    retry = next(event for event in events if event["type"] == "validator_retry")
    assert retry == {"type": "validator_retry", "retry": 1, "reason": reason}
    assert events[-1]["solution"]["answers"][0]["chosen_index"] == 1


def test_wrong_answer_shape_is_reported(client: TestClient) -> None:
    """A final answer to a choice part names the part's real answer type."""
    wrong = {
        "answers": [
            {
                "part_id": "p1",
                "answer_type": "final",
                "final_key": {"format": "number", "value": 1},
            },
            VALID["answers"][1],
        ]
    }
    with solve_agent.override(model=scripted(wrong, VALID)):
        events = solve(client, TWO_TARGETS)

    retry = next(event for event in events if event["type"] == "validator_retry")
    assert retry["reason"] == "part p1 is a choice part, not final"


def test_exhausted_retries_end_with_a_validation_error(client: TestClient) -> None:
    """Three rejected solutions exceed retries=2: two retry events, then a validation error."""
    with solve_agent.override(model=scripted(MISSING, BAD_INDEX, MISSING)):
        events = solve(client, TWO_TARGETS)

    assert kinds(events) == ["started", "validator_retry", "validator_retry", "error"]
    assert events[-1] == {
        "type": "error",
        "detail": messages.OUTPUT_VALIDATION_FAILED,
        "code": "validation",
    }


def test_repeated_target_is_422(client: TestClient) -> None:
    """A request naming a target part twice is rejected before any model call."""
    response = client.post(PATH, json={**BODY, "target_part_ids": ["p1", "p1"]})

    assert response.status_code == 422


def test_model_failure_is_a_provider_error(client: TestClient) -> None:
    """A model or network fault ends the stream with a retryable provider error."""
    with solve_agent.override(model=failing_model(RuntimeError("provider down"))):
        events = solve(client, TWO_TARGETS)

    assert [event["type"] for event in events] == ["started", "error"]
    assert events[-1] == {"type": "error", "detail": messages.RUN_FAILED, "code": "provider"}
