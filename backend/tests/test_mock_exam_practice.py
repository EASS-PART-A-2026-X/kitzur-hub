"""Saving a mock exam part to practice: the inferred lecture link and the stimulus limit."""

from typing import Any

import pytest
from fastapi.testclient import TestClient
from kitzur_contracts.limits import MAX_STIMULI
from kitzur_contracts.questions import PartSpec
from kitzur_contracts.stimuli import TextStimulus
from sqlmodel import Session

from app.mock_exams.practice import practice_copy
from app.models.lecture import Lecture
from app.models.mock_exam import MockExamQuestion
from app.question_build import QuestionInvalid
from tests.test_search import add_lecture, engine_of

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
        body = practice_copy(session, question, None, question.parts[0])
    assert body.lecture_id == lecture_id


def test_deleted_lecture_is_not_linked(client: TestClient, course_id: int) -> None:
    """A lecture deleted since generation leaves the copy unlinked instead of failing."""
    lecture_id = add_lecture(engine_of(client), course_id, ["q"])
    question = _question(_container(lecture_id))
    with Session(engine_of(client)) as session:
        session.delete(session.get(Lecture, lecture_id))
        session.commit()
        body = practice_copy(session, question, None, question.parts[0])
    assert body.lecture_id is None


def test_too_many_shown_stimuli_is_a_clean_error(client: TestClient) -> None:
    """A part showing its parent's and its own stimuli may exceed a practice question's limit."""
    count = MAX_STIMULI + 1
    refs = [f"t{n}" for n in range(count)]
    half = count // 2
    part = {**_container(1, refs[:half]), "grounding": None}
    part["sub_parts"] = [{**SUB, "stimulus_refs": refs[half:]}]
    question = _question(part, stimuli=count)
    with Session(engine_of(client)) as session, pytest.raises(QuestionInvalid, match="at most"):
        practice_copy(session, question, None, question.parts[0])
