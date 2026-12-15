"""POST /exams/generate-question: the NDJSON contract, template checks and offline drafts."""

import pytest
from fastapi.testclient import TestClient
from kitzur_contracts.exam_stream import GenerateQuestionStreamEvent
from kitzur_contracts.limits import EXAM_RUBRIC_ITEMS_MAX, EXAM_RUBRIC_ITEMS_MIN, QUOTE_MAX
from kitzur_contracts.mock_exams import GeneratedQuestionDraft
from kitzur_contracts.questions import AnswerType, leaf_parts
from kitzur_contracts.templates import SolverKind, TemplateQuestion, template_leaf_parts
from pydantic import TypeAdapter

from app import exam_prompts, messages
from app.agents.exam_generate import generate_agent, template_issues
from app.exam_shapes import part_shape
from app.offline_exam_data import DEMO_QUESTIONS, OFFLINE_EXAMS
from app.offline_generic_draft import generic_draft
from tests.helpers import (
    CUSTOM,
    assert_progress_then_result,
    failing_model,
    kinds,
    scripted,
    stream_events,
)

EVENTS = TypeAdapter(GenerateQuestionStreamEvent)
PATH = "/exams/generate-question"
EXCERPT_TEXT = (
    "  בתכנות דינמי אנחנו מגדירים תת-בעיה, כותבים נוסחת נסיגה וממלאים טבלה מהמקרים הקטנים "
    "אל הגדולים, כך שכל תא מחושב פעם אחת בלבד.  "
)
EXCERPT = {
    "lecture_id": 7,
    "lecture_title": "הרצאה 2: תכנות דינמי",
    "segment_index": 4,
    "timestamp": "12:30",
    "text": EXCERPT_TEXT,
}
# The parent's stimuli as the backend passes them: its own text and its drawn knapsack table.
PARENT_STIMULI = [
    OFFLINE_EXAMS.drafts["q1"].stimuli[0].model_dump(),
    {
        "id": "s1_knap",
        "kind": "table",
        "title": "מכשירי המדידה המועמדים",
        "headers": ["מכשיר", "מסה", "תועלת"],
        "rows": [["1", "2", "6"]],
    },
]


def body(question_id: str, **extra: object) -> dict:
    """Build a generation request for one demo template question.

    Args:
        question_id: The demo question's id.
        **extra: Fields to add or replace.

    Returns:
        The request body.
    """
    question = DEMO_QUESTIONS[question_id].model_dump(mode="json")
    return {"course_name": "אלגוריתמים 1", "template_question": question, **extra}


def generate(client: TestClient, request: dict) -> list[dict]:
    """Post a generation request and return its decoded events."""
    return stream_events(client, PATH, request, EVENTS)


def draft_of(events: list[dict]) -> GeneratedQuestionDraft:
    """Return the validated draft of a successful stream."""
    return GeneratedQuestionDraft.model_validate(assert_progress_then_result(events)["draft"])


@pytest.mark.parametrize("question_id", ["q1", "q2", "q3", "q4"])
def test_offline_demo_question_follows_its_template(client: TestClient, question_id: str) -> None:
    """Each demo question streams a grounded variant with the template's exact structure."""
    parent = {"template_question_id": "q1", "prompt": "תרחיש הלוויין", "stimuli": PARENT_STIMULI}
    extra = {"parent_context": parent} if question_id == "q2" else {}
    draft = draft_of(generate(client, body(question_id, excerpts=[EXCERPT], **extra)))

    template = DEMO_QUESTIONS[question_id]
    assert draft.prompt == OFFLINE_EXAMS.drafts[question_id].prompt
    assert [part_shape(p) for p in draft.parts] == [part_shape(p) for p in template.parts]
    assert draft.choose_k == template.choose_k
    solver_leaves = {
        leaf.id
        for leaf in template_leaf_parts(template.parts)
        if leaf.solver_kind != SolverKind.NONE
    }
    assert draft.part_solvers.keys() == solver_leaves
    assert set(draft.part_solvers.values()) <= draft.solver_bundles.keys()
    for leaf in leaf_parts(draft.parts):
        assert leaf.grounding is not None
        assert leaf.grounding.lecture_id == EXCERPT["lecture_id"]
        assert leaf.grounding.segment_index == EXCERPT["segment_index"]
        assert leaf.grounding.timestamp == EXCERPT["timestamp"]
        quote = leaf.grounding.quote or ""
        assert quote
        assert len(quote) <= QUOTE_MAX
        assert quote in EXCERPT_TEXT
        if leaf.answer_type == AnswerType.RUBRIC:
            assert EXAM_RUBRIC_ITEMS_MIN <= len(leaf.rubric) <= EXAM_RUBRIC_ITEMS_MAX


def test_solver_questions_carry_bundles(client: TestClient) -> None:
    """q1 shares one knapsack bundle between its two solver parts; q4 has four bundles."""
    q1 = draft_of(generate(client, body("q1")))
    q4 = draft_of(generate(client, body("q4")))

    assert q1.part_solvers == {"q1b1": "s1_knap", "q1b2": "s1_knap"}
    assert q4.part_solvers == {
        "q4a1": "s4_huff",
        "q4b1": "s4_mst",
        "q4b2": "s4_prim",
        "q4c1": "s4_kmp",
    }
    assert all(leaf.grounding is None for leaf in leaf_parts(q1.parts))


def test_shared_question_refers_to_its_parents_stimuli(client: TestClient) -> None:
    """q2 builds on the parent's stimuli by id and does not draw them again."""
    parent = {"template_question_id": "q1", "prompt": "תרחיש הלוויין", "stimuli": PARENT_STIMULI}
    draft = draft_of(generate(client, body("q2", parent_context=parent)))

    assert draft.parts[0].stimulus_refs == ["s1_story", "s1_knap"]
    assert draft.stimuli == []
    assert draft.solver_bundles == {}


def test_custom_template_gets_a_generic_draft(client: TestClient) -> None:
    """Any template question gets a draft with its exact structure and keyed solver parts."""
    request = {"course_name": "קורס", "template_question": CUSTOM, "retry_feedback": "תקנו"}
    draft = draft_of(generate(client, request))

    assert draft.choose_k == 2
    assert [p.id for p in leaf_parts(draft.parts)] == ["c1", "c2", "c3x", "c3y", "c4"]
    choice, number, bfs, dfs, rubric = leaf_parts(draft.parts)
    assert choice.correct_index == 0
    assert len(choice.options) >= 2
    assert number.final_key == OFFLINE_EXAMS.final_keys["number"]
    assert draft.part_solvers == {"c3x": "b_bfs", "c3y": "b_dfs"}
    assert bfs.stimulus_refs == ["b_bfs"]
    assert bfs.final_key == OFFLINE_EXAMS.traversals[SolverKind.BFS_ORDER].key
    assert dfs.final_key == OFFLINE_EXAMS.traversals[SolverKind.DFS_ORDER].key
    assert [item.points for item in rubric.rubric] == [1.5, 1.5, 2.0]
    assert all(leaf.grounding is None for leaf in leaf_parts(draft.parts))


def test_edited_demo_structure_falls_back_to_a_generic_draft(client: TestClient) -> None:
    """A demo id whose points were edited no longer matches the demo variant."""
    request = body("q3")
    request["template_question"]["parts"][0]["points"] = 20
    draft = draft_of(generate(client, request))

    assert draft.prompt != OFFLINE_EXAMS.drafts["q3"].prompt
    assert draft.parts[0].points == 20


VALID = OFFLINE_EXAMS.drafts["q1"].model_dump(mode="json")
# The contract accepts it, the template check does not: its solver parts name no bundle.
NO_SOLVERS = {**VALID, "part_solvers": {}}
# The contract rejects it: a rubric whose items do not add up to the part's points.
BAD_RUBRIC = {
    **VALID,
    "parts": [{**VALID["parts"][0], "points": 9}, VALID["parts"][1]],
}


def test_template_check_triggers_one_validator_retry(client: TestClient) -> None:
    """A draft that ignores the template is sent back once, reported, and the second one wins."""
    with generate_agent.override(model=scripted(NO_SOLVERS, VALID)):
        events = generate(client, body("q1"))

    assert kinds(events) == ["started", "validator_retry", "result"]
    retry = next(event for event in events if event["type"] == "validator_retry")
    assert retry["retry"] == 1
    assert "part q1b1 (knapsack_01_value) needs part_solvers[q1b1]" in retry["reason"]
    assert events[-1]["draft"] == VALID


def test_contract_rejection_is_a_validator_retry_too(client: TestClient) -> None:
    """A draft the contract model rejects is reported as a retry with the validation error."""
    with generate_agent.override(model=scripted(BAD_RUBRIC, VALID)):
        events = generate(client, body("q1"))

    assert kinds(events) == ["started", "validator_retry", "result"]
    retry = next(event for event in events if event["type"] == "validator_retry")
    assert retry["reason"].startswith("parts.0: ")


@pytest.mark.parametrize(
    "outputs",
    [(NO_SOLVERS, NO_SOLVERS, NO_SOLVERS), (NO_SOLVERS, BAD_RUBRIC, BAD_RUBRIC)],
)
def test_exhausted_retries_end_with_a_validation_error(
    client: TestClient, outputs: tuple[dict, dict, dict]
) -> None:
    """Three rejected drafts exceed retries=2: two retry events, then a validation error."""
    with generate_agent.override(model=scripted(*outputs)):
        events = generate(client, body("q1"))

    assert kinds(events) == ["started", "validator_retry", "validator_retry", "error"]
    assert events[-1] == {
        "type": "error",
        "detail": messages.OUTPUT_VALIDATION_FAILED,
        "code": "validation",
    }


def test_template_question_is_required(client: TestClient) -> None:
    """A request without a template question is rejected before any model call."""
    response = client.post(PATH, json={"course_name": "קורס"})

    assert response.status_code == 422


def test_model_failure_is_a_provider_error(client: TestClient) -> None:
    """A model or network fault ends the stream with a retryable provider error."""
    with generate_agent.override(model=failing_model(RuntimeError("provider down"))):
        events = generate(client, body("q1"))

    assert [event["type"] for event in events] == ["started", "error"]
    assert events[-1] == {"type": "error", "detail": messages.RUN_FAILED, "code": "provider"}


@pytest.mark.parametrize("points", [1.0, 0.5])
def test_offline_rubric_part_under_one_and_a_half_points_passes(
    client: TestClient, points: float
) -> None:
    """A rubric part too small for half-point items still gets a full rubric that is accepted."""
    template = {
        **CUSTOM,
        "parts": [*CUSTOM["parts"][:-1], {**CUSTOM["parts"][-1], "points": points}],
    }
    events = generate(client, {"course_name": "קורס", "template_question": template})

    rubric = leaf_parts(draft_of(events).parts)[-1]
    assert kinds(events) == ["started", "result"]
    assert len(rubric.rubric) == EXAM_RUBRIC_ITEMS_MIN
    assert sum(item.points for item in rubric.rubric) == pytest.approx(points)


TEMPLATE = TemplateQuestion.model_validate(CUSTOM)
DRAFT = generic_draft(TEMPLATE)
BFS_BUNDLE = DRAFT.solver_bundles["b_bfs"]
SHORT_RUBRIC = DRAFT.parts[-1].model_copy(update={"rubric": DRAFT.parts[-1].rubric[:2]})


@pytest.mark.parametrize(
    ("template", "draft", "issue"),
    [
        (
            TEMPLATE.model_copy(update={"choose_k": None}),
            DRAFT,
            exam_prompts.RETRY_CHOOSE_K.format(expected=None, got=2),
        ),
        (
            TEMPLATE.model_copy(
                update={"parts": [TEMPLATE.parts[0].model_copy(update={"points": 8})]}
            ),
            DRAFT,
            exam_prompts.RETRY_PART_SHAPE.format(
                expected=[part_shape(TEMPLATE.parts[0].model_copy(update={"points": 8}))],
                got=[part_shape(part) for part in DRAFT.parts],
            ),
        ),
        (
            TEMPLATE,
            DRAFT.model_copy(update={"part_solvers": {"c3y": "b_dfs"}}),
            exam_prompts.RETRY_NO_BUNDLE.format(part_id="c3x", solver="bfs_order"),
        ),
        (
            TEMPLATE,
            DRAFT.model_copy(update={"part_solvers": {"c3x": "b_dfs", "c3y": "b_dfs"}}),
            exam_prompts.RETRY_WRONG_BUNDLE.format(
                part_id="c3x", solver="bfs_order", expected="bfs", got="dfs"
            ),
        ),
        (
            TEMPLATE,
            DRAFT.model_copy(
                update={
                    "solver_bundles": {**DRAFT.solver_bundles, "b_hidden": BFS_BUNDLE},
                    "part_solvers": {**DRAFT.part_solvers, "c3x": "b_hidden"},
                }
            ),
            exam_prompts.RETRY_BUNDLE_NOT_SHOWN.format(part_id="c3x", bundle="b_hidden"),
        ),
        (
            TEMPLATE,
            DRAFT.model_copy(update={"parts": [*DRAFT.parts[:-1], SHORT_RUBRIC]}),
            exam_prompts.RETRY_RUBRIC_SIZE.format(
                part_id="c4", low=EXAM_RUBRIC_ITEMS_MIN, high=EXAM_RUBRIC_ITEMS_MAX, count=2
            ),
        ),
    ],
    ids=["choose-k", "part-shape", "no-bundle", "wrong-bundle", "bundle-not-shown", "rubric-size"],
)
def test_template_issues_name_each_break(
    template: TemplateQuestion, draft: GeneratedQuestionDraft, issue: str
) -> None:
    """Each way a draft can break its template question yields its own retry reason."""
    assert template_issues(template, draft) == [issue]


def test_generic_draft_follows_its_template() -> None:
    """The unbroken generic draft of the custom template has no issues."""
    assert template_issues(TEMPLATE, DRAFT) == []


def test_points_within_tolerance_match_the_template() -> None:
    """A part worth 7 written as 7.0000001 still follows the template."""
    close = DRAFT.parts[0].model_copy(update={"points": 7.0000001})
    draft = DRAFT.model_copy(update={"parts": [close, *DRAFT.parts[1:]]})

    assert template_issues(TEMPLATE, draft) == []
