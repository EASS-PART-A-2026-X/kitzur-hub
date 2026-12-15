"""Exam templates: valid shapes, every validator rule, point helpers and the stream contract."""

import copy
from typing import Any

import pytest
from pydantic import TypeAdapter, ValidationError

from kitzur_contracts.enums import ExamTerm
from kitzur_contracts.final_keys import FinalFormat
from kitzur_contracts.limits import (
    COURSE_NAME_MAX,
    EXAM_YEAR_MAX,
    EXAM_YEAR_MIN,
    FILENAME_MAX,
    TEMPLATE_EXAM_TEXT_MAX,
)
from kitzur_contracts.template_stream import (
    TemplateExtractExam,
    TemplateExtractRequest,
    TemplateResult,
    TemplateStreamEvent,
)
from kitzur_contracts.templates import (
    SOLVER_FINAL_FORMAT,
    ExamTemplateSpec,
    SolverKind,
    TemplatePart,
    TemplateQuestion,
    template_leaf_parts,
    template_question_points,
    template_total_points,
)

VALUE = {
    "id": "a",
    "label": "א",
    "points": 10,
    "pattern": "Fill the DP table and give the optimal value",
    "stimulus_kind": "table",
    "answer_type": "final",
    "final_format": "number",
    "solver_kind": "knapsack_01_value",
}
PROOF = {"id": "b", "label": "ב", "points": 5, "pattern": "Prove it", "answer_type": "rubric"}
CONTAINER = {
    "id": "c",
    "label": "ג",
    "points": 8,
    "pattern": "Two short items",
    "sub_parts": [
        {"id": "c1", "label": "1", "points": 3, "pattern": "Pick one", "answer_type": "choice"},
        {"id": "c2", "label": "2", "points": 5, "pattern": "Explain", "answer_type": "rubric"},
    ],
}
Q1 = {"id": "q1", "topic": "Knapsack", "parts": [VALUE, CONTAINER]}
Q2 = {"id": "q2", "topic": "Knapsack items", "shares_stimulus_with": "q1", "parts": [PROOF]}
Q3 = {
    "id": "q3",
    "topic": "Graphs",
    "choose_k": 2,
    "parts": [{**PROOF, "id": "x", "points": 10}, {**PROOF, "id": "y"}, {**PROOF, "id": "z"}],
}
SPEC = {
    "duration_minutes": 180,
    "cap_points": 30,
    "rules": ["Open material"],
    "questions": [Q1, Q2, Q3],
}


def spec_with(**changes: Any) -> dict[str, Any]:
    """Return a deep copy of the valid template with top-level fields replaced."""
    return {**copy.deepcopy(SPEC), **changes}


def test_valid_template_and_points() -> None:
    """Sub-parts, choose_k, shared stimuli and solvers fit; totals respect choose_k."""
    spec = ExamTemplateSpec.model_validate(SPEC)

    assert [template_question_points(q) for q in spec.questions] == [18, 5, 15]
    assert template_total_points(spec) == 38
    assert [p.id for p in template_leaf_parts(spec.questions[0].parts)] == ["a", "c1", "c2"]


def test_every_solver_has_its_final_format() -> None:
    """Each solver but NONE maps to the format its key comes in."""
    assert set(SOLVER_FINAL_FORMAT) == set(SolverKind) - {SolverKind.NONE}
    for solver, final_format in SOLVER_FINAL_FORMAT.items():
        part = {**VALUE, "solver_kind": solver, "final_format": final_format}
        assert TemplatePart.model_validate(part).solver_kind == solver


@pytest.mark.parametrize(
    "part",
    [
        {**CONTAINER, "answer_type": "rubric"},
        {**CONTAINER, "final_format": "number"},
        {**CONTAINER, "solver_kind": "kmp_prefix"},
        {**CONTAINER, "sub_parts": [{**CONTAINER, "id": "d", "points": 8}]},
        {**CONTAINER, "sub_parts": [CONTAINER["sub_parts"][0]] * 2, "points": 6},
        {**CONTAINER, "points": 9},
        {**PROOF, "answer_type": None},
        {**VALUE, "final_format": None, "solver_kind": "none"},
        {**PROOF, "final_format": "number"},
        {**PROOF, "solver_kind": "kmp_prefix"},
        {**VALUE, "final_format": FinalFormat.SEQUENCE},
        {**VALUE, "pattern": ""},
        {**VALUE, "extra": 1},
    ],
    ids=[
        "container-answer-type",
        "container-final-format",
        "container-solver",
        "nested-sub-parts",
        "duplicate-sub-part-ids",
        "sub-part-points-sum",
        "leaf-without-type",
        "final-without-format",
        "format-on-rubric",
        "solver-on-rubric",
        "solver-wrong-format",
        "empty-pattern",
        "unknown-field",
    ],
)
def test_bad_parts_are_rejected(part: dict[str, Any]) -> None:
    """Every part rule fails validation."""
    with pytest.raises(ValidationError):
        TemplatePart.model_validate(part)


@pytest.mark.parametrize(
    "question",
    [
        {**Q1, "parts": [VALUE, {**PROOF, "id": "a"}]},
        {**Q1, "parts": [VALUE, {**PROOF, "id": "c1"}, CONTAINER]},
        {**Q3, "choose_k": 3},
        {**Q3, "choose_k": 0},
        {**Q1, "parts": []},
    ],
    ids=["duplicate-part", "part-clashes-sub-part", "choose-all", "choose-zero", "no-parts"],
)
def test_bad_questions_are_rejected(question: dict[str, Any]) -> None:
    """Part ids are unique across a question and choose_k leaves a part out."""
    with pytest.raises(ValidationError):
        TemplateQuestion.model_validate(question)


@pytest.mark.parametrize(
    "spec",
    [
        spec_with(questions=[Q1, {**Q2, "id": "q1"}]),
        spec_with(questions=[Q2, Q1]),
        spec_with(questions=[Q1, {**Q2, "shares_stimulus_with": "q2"}]),
        spec_with(questions=[Q1, {**Q2, "shares_stimulus_with": "q9"}]),
        spec_with(cap_points=38.5),
        spec_with(cap_points=0),
        spec_with(duration_minutes=10),
        spec_with(duration_minutes=400),
        spec_with(rules=[""]),
        spec_with(rules=["r"] * 13),
        spec_with(questions=[]),
    ],
    ids=[
        "duplicate-question",
        "shares-later",
        "shares-self",
        "shares-unknown",
        "cap-above-total",
        "cap-zero",
        "too-short",
        "too-long",
        "empty-rule",
        "too-many-rules",
        "no-questions",
    ],
)
def test_bad_templates_are_rejected(spec: dict[str, Any]) -> None:
    """Every exam-wide rule fails validation."""
    with pytest.raises(ValidationError):
        ExamTemplateSpec.model_validate(spec)


def test_cap_equal_to_total_is_allowed() -> None:
    """The cap may equal the total points."""
    assert ExamTemplateSpec.model_validate(spec_with(cap_points=38)).cap_points == 38


def test_extract_request_limits() -> None:
    """At least one and at most three exams, each weighted in (0, 1]."""
    exam = {"material_id": 1, "filename": "a.txt", "weight": 1.0, "text": "Q1"}
    assert TemplateExtractRequest(course_name="Alg", exams=[exam]).exams[0].exam_year is None
    for exams in ([], [exam] * 4, [{**exam, "weight": 0}], [{**exam, "weight": 1.5}]):
        with pytest.raises(ValidationError):
            TemplateExtractRequest.model_validate({"course_name": "Alg", "exams": exams})


def test_stream_result_event_parses() -> None:
    """The result event of the template stream carries a validated template."""
    event = TypeAdapter(TemplateStreamEvent).validate_python({"type": "result", "template": SPEC})
    assert isinstance(event, TemplateResult)
    assert event.template.questions[1].shares_stimulus_with == "q1"


EXAM = {"material_id": 1, "filename": "a.txt", "weight": 1.0, "text": "Q1"}


def test_extract_exam_keeps_typed_year_and_term() -> None:
    """A dated exam parses its term into the shared enum."""
    exam = TemplateExtractExam.model_validate(
        {**EXAM, "exam_year": EXAM_YEAR_MAX, "exam_term": "summer_moed_b"}
    )
    assert exam.exam_term is ExamTerm.SUMMER_MOED_B
    assert exam.exam_year == EXAM_YEAR_MAX


@pytest.mark.parametrize(
    "changes",
    [
        {"exam_year": EXAM_YEAR_MIN - 1},
        {"exam_year": EXAM_YEAR_MAX + 1},
        {"exam_term": "winter_moed_a"},
        {"filename": "f" * (FILENAME_MAX + 1)},
        {"text": "t" * (TEMPLATE_EXAM_TEXT_MAX + 1)},
    ],
    ids=["year-low", "year-high", "term", "filename", "text"],
)
def test_extract_exam_bounds(changes: dict[str, Any]) -> None:
    """Exam metadata follows the material table; the text stays within the AI budget."""
    with pytest.raises(ValidationError):
        TemplateExtractExam.model_validate({**EXAM, **changes})


def test_extract_request_course_name_is_bounded() -> None:
    """The course name is at most ``COURSE_NAME_MAX`` characters, like the course table."""
    with pytest.raises(ValidationError):
        TemplateExtractRequest.model_validate(
            {"course_name": "c" * (COURSE_NAME_MAX + 1), "exams": [EXAM]}
        )


@pytest.mark.parametrize("cap", [float("inf"), float("nan")])
def test_cap_points_is_finite(cap: float) -> None:
    """An infinite or undefined cap is a schema error."""
    with pytest.raises(ValidationError):
        ExamTemplateSpec.model_validate(spec_with(cap_points=cap))


def test_result_event_forbids_extra_fields() -> None:
    """A template result with an unknown field is a schema error."""
    with pytest.raises(ValidationError, match="Extra inputs are not permitted"):
        TemplateResult.model_validate({"type": "result", "template": SPEC, "extra": 1})
