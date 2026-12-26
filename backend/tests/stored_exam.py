"""A stored two-question mock exam and the calls that take it, shared by the attempt tests."""

from datetime import UTC, datetime
from typing import Any

import httpx
from fastapi.testclient import TestClient
from kitzur_contracts.questions import PartSpec
from kitzur_contracts.stimuli import TableStimulus, TextStimulus
from sqlmodel import Session

from app.models.mock_exam import MockExam, MockExamQuestion
from tests.app_helpers import add_lecture, engine_of

# Below what the sample answers earn, so every scoring test exceeds it and is capped.
CAP = 10.0
TABLE = {"id": "s1", "kind": "table", "title": "Items", "headers": ["i"], "rows": [["A"]]}
STORY = {"id": "t1", "kind": "text", "title": "Story", "body": "A thief packs a bag"}
CHOICE = {
    "id": "a",
    "label": "א",
    "points": 4,
    "answer_type": "choice",
    "options": ["5", "7"],
    "correct_index": 1,
    "explanation": "A and B fit",
    "stimulus_refs": ["s1"],
}
FINAL = {
    "id": "b",
    "label": "ב",
    "points": 4,
    "answer_type": "final",
    "final_format": "number",
    "final_key": {"format": "number", "value": 7},
}
PROOF = {
    "id": "c",
    "label": "ג",
    "points": 6,
    "answer_type": "rubric",
    "model_solution": "Exchange argument",
    "rubric": [
        {"id": "r1", "text": "Exchange", "points": 3},
        {"id": "r2", "text": "QED", "points": 3},
    ],
}


def _container(lecture_id: int) -> dict[str, Any]:
    """A part with two grounded sub-parts that shows the parent's table."""
    grounding = {"lecture_id": lecture_id, "segment_index": 0, "timestamp": "00:00", "quote": "q"}
    sub = {**FINAL, "id": "d1", "label": "1", "points": 2, "grounding": grounding}
    return {
        "id": "d",
        "label": "ד",
        "points": 4,
        "stimulus_refs": ["s1"],
        "sub_parts": [sub, {**sub, "id": "d2", "label": "2"}],
    }


def store_exam(client: TestClient, course_id: int) -> tuple[int, int, int]:
    """Store an exam of two questions (q2 shares q1's table); return the exam and question ids.

    q1 holds choice, final and rubric parts (14 points); q2 holds the container part and a
    final part under choose 1 (4 points). The total is 18 and the cap 10.
    """
    lecture_id = add_lecture(engine_of(client), course_id, ["q"])
    with Session(engine_of(client)) as session:
        exam = MockExam(
            course_id=course_id,
            title="Mock 1",
            duration_minutes=60,
            total_points=18,
            cap_points=CAP,
            rules=["Closed"],
            warnings=[],
            created_at=datetime(2026, 12, 15, tzinfo=UTC),
        )
        session.add(exam)
        session.flush()
        assert exam.id is not None
        q1 = MockExamQuestion(
            mock_exam_id=exam.id,
            position=1,
            template_question_id="q1",
            prompt="Pack the bag",
            topic="Knapsack",
            points=14,
            stimuli=[TableStimulus.model_validate(TABLE), TextStimulus.model_validate(STORY)],
            parts=[PartSpec.model_validate(p) for p in (CHOICE, FINAL, PROOF)],
        )
        session.add(q1)
        session.flush()
        q2 = MockExamQuestion(
            mock_exam_id=exam.id,
            position=2,
            template_question_id="q2",
            prompt="Same bag",
            topic="Knapsack",
            choose_k=1,
            shared_stimulus_from_id=q1.id,
            points=4,
            stimuli=[],
            parts=[PartSpec.model_validate(p) for p in (_container(lecture_id), FINAL)],
        )
        session.add(q2)
        session.commit()
        assert q1.id is not None and q2.id is not None
        return exam.id, q1.id, q2.id


# Right answers to q1's choice and final parts, worth 4 points each.
CHOICE_RIGHT = {"answer_type": "choice", "part_id": "a", "chosen_index": 1}
FINAL_RIGHT = {"answer_type": "final", "part_id": "b", "value": "7"}


def ticks_body(question_id: int, ticked: list[str] | None = None) -> dict[str, Any]:
    """Build the rubric body for part ``c``, ticking its first item unless told otherwise."""
    items = ["r1"] if ticked is None else ticked
    rubric = [{"answer_type": "rubric", "part_id": "c", "ticked": items}]
    return {"question_id": question_id, "rubric": rubric}


def start(client: TestClient, exam_id: int) -> dict[str, Any]:
    """Start an attempt and return it."""
    response = client.post(f"/mock-exams/{exam_id}/attempts")
    assert response.status_code == 201, response.text
    return response.json()


def submit(client: TestClient, attempt_id: int, answers: dict[int, list]) -> httpx.Response:
    """Submit answers keyed by question id."""
    return client.post(f"/mock-exam-attempts/{attempt_id}/submit", json={"answers": answers})
