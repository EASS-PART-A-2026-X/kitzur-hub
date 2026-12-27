"""Saving a mock exam part to practice: a copy that makes sense without its exam."""

from typing import Any

import pytest
from fastapi.testclient import TestClient
from kitzur_contracts.limits import MAX_STIMULI, QUESTION_PROMPT_MAX
from kitzur_contracts.questions import PartSpec
from kitzur_contracts.stimuli import TextStimulus
from sqlmodel import Session

from app.mock_exams.choice_rule import without_choice_rule
from app.mock_exams.practice import practice_copy
from app.models.mock_exam import MockExamQuestion
from app.question_build import QuestionInvalid
from tests.app_helpers import add_lecture, engine_of

SUB = {
    "id": "a1",
    "label": "1",
    "points": 2,
    "answer_type": "final",
    "final_format": "number",
    "final_key": {"format": "number", "value": 7},
}


def _grounding(lecture_id: int) -> dict[str, Any]:
    """A grounding in the given lecture."""
    return {"lecture_id": lecture_id, "segment_index": 0, "timestamp": "00:00", "quote": "q"}


def _question(part: dict[str, Any], stimuli: int = 0) -> MockExamQuestion:
    """An unsaved mock exam question holding one part and some text stimuli."""
    texts = [
        TextStimulus.model_validate({"id": f"t{n}", "kind": "text", "title": "T", "body": "B"})
        for n in range(stimuli)
    ]
    return MockExamQuestion(
        mock_exam_id=1,
        position=1,
        template_question_id="q1",
        prompt="P",
        topic="T",
        points=2,
        stimuli=texts,
        parts=[PartSpec.model_validate(part)],
    )


def _container(lecture_id: int, refs: list[str] | None = None) -> dict[str, Any]:
    """A container part grounded on itself, with an ungrounded sub-part."""
    return {
        "id": "a",
        "label": "א",
        "points": 2,
        "grounding": _grounding(lecture_id),
        "stimulus_refs": refs or [],
        "sub_parts": [SUB],
    }


def test_container_grounding_links_the_lecture(client: TestClient, course_id: int) -> None:
    """A grounding on the container part counts, not only those on its sub-parts."""
    lecture_id = add_lecture(engine_of(client), course_id, ["q"])
    question = _question(_container(lecture_id))
    with Session(engine_of(client)) as session:
        body = practice_copy(session, course_id, question, {}, question.parts[0])
    assert body.lecture_id == lecture_id


def test_too_many_shown_stimuli_is_a_clean_error(client: TestClient) -> None:
    """A part showing its parent's and its own stimuli may exceed a practice question's limit."""
    count = MAX_STIMULI + 1
    refs = [f"t{n}" for n in range(count)]
    half = count // 2
    part = {**_container(1, refs[:half]), "grounding": None}
    part["sub_parts"] = [{**SUB, "stimulus_refs": refs[half:]}]
    question = _question(part, stimuli=count)
    with Session(engine_of(client)) as session, pytest.raises(QuestionInvalid, match="at most"):
        practice_copy(session, 1, question, {}, question.parts[0])


@pytest.mark.parametrize(
    ("prompt", "kept"),
    [
        ("בחרו שניים מבין שלושת הסעיפים. נמקו כל טענה.", "נמקו כל טענה."),
        ("נתון גרף G. יש לענות על 2 מתוך 3 הסעיפים הבאים: הסבירו.", "נתון גרף G. הסבירו."),
        ("בחרו שני סעיפים ונמקו כל טענה.", "נמקו כל טענה."),
        ("Choose two of the three parts below, and explain each step.", "explain each step."),
        ("Answer 2 out of 3 parts (the best two count). Show work.", "Show work."),
        ("ענו על שניים משלושת הסעיפים הבאים.", ""),
        ("בחרו 2 צמתים בגרף. חשבו את המרחק.", "בחרו 2 צמתים בגרף. חשבו את המרחק."),
        ("Choose two vertices of the graph.", "Choose two vertices of the graph."),
    ],
)
def test_choice_rule_leaves_and_the_rest_of_the_text_stays(prompt: str, kept: str) -> None:
    """Only the clause about how many parts to answer goes."""
    assert without_choice_rule(prompt) == kept


def test_a_copy_drops_the_choice_rule_only_when_the_question_has_one(client: TestClient) -> None:
    """One part is left, so "answer two of three" is false; a mandatory question keeps its text."""
    question = _question(SUB)
    question.prompt = "Answer two of the three parts. Prove each claim."
    with Session(engine_of(client)) as session:
        assert practice_copy(session, 1, question, {}, question.parts[0]).prompt == question.prompt
        question.choose_k = 2
        assert practice_copy(session, 1, question, {}, question.parts[0]).prompt == (
            "Prove each claim."
        )
        question.prompt = "Answer two of the three parts."
        assert practice_copy(session, 1, question, {}, question.parts[0]).prompt == "T"


def test_a_copy_brings_the_scenario_it_builds_on(client: TestClient) -> None:
    """The earlier question's text and data come along, unless the text would be too long."""
    first = _question(SUB, stimuli=2)
    first.id = 1
    first.prompt = "A bakery plans its night shift."
    second = _question(SUB)
    second.id = 2
    second.prompt = "Continuing the bakery scenario, a new limit is added."
    second.shared_stimulus_from_id = 1
    by_id = {1: first, 2: second}
    with Session(engine_of(client)) as session:
        copied = practice_copy(session, 1, second, by_id, second.parts[0])
        assert copied.prompt == f"{first.prompt}\n\n{second.prompt}"
        assert [stimulus.id for stimulus in copied.stimuli] == ["t0", "t1"]
        first.prompt = "x" * QUESTION_PROMPT_MAX
        assert practice_copy(session, 1, second, by_id, second.parts[0]).prompt == second.prompt


def test_a_copy_leaves_out_data_only_a_sibling_part_uses(client: TestClient) -> None:
    """Data no part names is meant for the whole question; a sibling's own graph is not."""
    question = _question(SUB, stimuli=2)
    sibling = PartSpec.model_validate({**SUB, "id": "b1", "stimulus_refs": ["t0"]})
    question.parts = [*question.parts, sibling]
    with Session(engine_of(client)) as session:
        copied = practice_copy(session, 1, question, {}, question.parts[0])
    assert [stimulus.id for stimulus in copied.stimuli] == ["t1"]
