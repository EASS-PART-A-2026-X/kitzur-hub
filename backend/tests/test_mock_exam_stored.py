"""Mock exams as the database holds them: chains of shared stimuli and old rounded points."""

import json
from copy import deepcopy
from typing import Any

import pytest
from fastapi.testclient import TestClient
from kitzur_contracts.stimuli import TextStimulus
from pydantic import ValidationError
from sqlalchemy import text
from sqlmodel import Session

from app.models.mock_exam import MockExamQuestion
from tests.app_helpers import engine_of
from tests.mock_exam_helpers import (
    SOLVED,
    SPEC,
    ExamAI,
    drafts,
    generate,
    generated,
    setup_course,
    solved,
)
from tests.stored_exam import FINAL, STORY, start, store_exam

NOTE = {**STORY, "id": "note", "title": "Note"}


def _store_parts(client: TestClient, question_id: int, parts: list[dict[str, Any]]) -> None:
    """Write a question's parts as raw JSON, past the checks that new data goes through."""
    with engine_of(client).begin() as connection:
        connection.execute(
            text("UPDATE mockexamquestion SET parts = :parts WHERE id = :id"),
            {"parts": json.dumps(parts), "id": question_id},
        )


def _thirds(points: float) -> list[dict[str, Any]]:
    """A container of two 3.333 point sub-parts, itself worth ``points``."""
    subs = [{**FINAL, "id": f"d{n}", "points": 3.333} for n in range(2)]
    return [{"id": "d", "label": "ד", "points": points, "sub_parts": subs}]


def test_an_exam_saved_with_rounded_points_loads(client: TestClient, course_id: int) -> None:
    """6.67 stored over sub-parts worth 6.666 reads as 6.666, so the exam can be taken."""
    exam_id, _, q2 = store_exam(client, course_id)
    _store_parts(client, q2, _thirds(6.67))

    response = client.get(f"/mock-exams/{exam_id}")

    assert response.status_code == 200, response.text
    assert response.json()["questions"][1]["parts"][0]["points"] == pytest.approx(6.666)
    assert start(client, exam_id)["status"] == "in_progress"


def test_points_that_are_not_the_old_rounding_still_fail(
    client: TestClient, course_id: int
) -> None:
    """The repair covers the one known rounding, not any container that does not add up."""
    _, _, q2 = store_exam(client, course_id)
    _store_parts(client, q2, _thirds(6.68))

    with (
        Session(engine_of(client)) as session,
        pytest.raises(ValidationError, match="must equal the sum"),
    ):
        session.get(MockExamQuestion, q2)


def test_stimuli_are_shared_through_a_chain(client: TestClient, course_id: int) -> None:
    """q3 builds on q2, which builds on q1: it shows q1's and q2's stimuli, and saves them."""
    exam_id, q1, q2 = store_exam(client, course_id)
    with Session(engine_of(client)) as session:
        first, second = session.get(MockExamQuestion, q1), session.get(MockExamQuestion, q2)
        assert first is not None and second is not None
        second.stimuli = [TextStimulus.model_validate(NOTE)]
        third = MockExamQuestion(
            mock_exam_id=exam_id,
            position=3,
            template_question_id="q3",
            prompt="Still the same bag",
            topic="Knapsack",
            shared_stimulus_from_id=q2,
            points=4,
            stimuli=[],
            parts=[first.parts[0]],
        )
        session.add_all([second, third])
        session.commit()
        q3 = third.id

    shown = client.get(f"/mock-exams/{exam_id}").json()["questions"][2]
    assert [s["id"] for s in shown["shared_stimuli"]] == ["s1", "t1", "note"]
    assert shown["shared_stimulus_from_position"] == 2
    saved = client.post(f"/mock-exams/{exam_id}/questions/{q3}/parts/a/save-to-practice")
    assert saved.status_code == 201, saved.text
    assert [s["id"] for s in saved.json()["stimuli"]] == ["s1"]


def test_generation_passes_stimuli_down_a_chain(client: TestClient, course_id: int) -> None:
    """A question sharing with q2 may use the table q2 shares from q1, and both AI calls see it."""
    lecture_id = setup_course(client, course_id)
    spec = deepcopy(SPEC)
    spec["questions"][2]["shares_stimulus_with"] = "q2"
    body = {"spec": spec, "confirm": True}
    assert client.put(f"/courses/{course_id}/exam-template", json=body).status_code == 200
    valid = drafts(lecture_id)
    valid["q3"]["parts"][0]["stimulus_refs"] = ["s1"]
    ai = ExamAI(
        [generated(d) for d in valid.values()], [solved(SOLVED["q2"]), solved(SOLVED["q3"])]
    )

    job = generate(client, course_id, ai)

    assert job["status"] == "done", job["error"]
    exam = client.get(f"/mock-exams/{job['result']['mock_exam_id']}").json()
    assert exam["warnings"] == []
    context = ai.bodies("/exams/generate-question")[2]["parent_context"]
    solve = ai.bodies("/exams/solve-parts")[1]
    sent = [context["stimuli"], solve["stimuli"], exam["questions"][2]["shared_stimuli"]]
    assert [[s["id"] for s in stimuli] for stimuli in sent] == [["s1"]] * 3
    assert solve["parent_prompt"] == context["prompt"] == valid["q2"]["prompt"]
