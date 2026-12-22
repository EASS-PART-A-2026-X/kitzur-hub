"""Stage 3.8a: mock exam and attempt routes, key redaction, grading, rubric ticks and practice."""

from datetime import UTC, datetime
from typing import Any

import pytest
from fastapi.testclient import TestClient
from kitzur_contracts.limits import TEMPLATE_QUESTIONS_MAX
from kitzur_contracts.questions import PartSpec
from kitzur_contracts.stimuli import TableStimulus, TextStimulus
from sqlmodel import Session

from app.models.mock_exam import MockExam, MockExamQuestion
from tests.mock_exam_helpers import KEY_FIELDS, field_names
from tests.test_search import add_lecture, engine_of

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


def _exam(client: TestClient, course_id: int) -> tuple[int, int, int]:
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


@pytest.fixture
def exam(client: TestClient, course_id: int) -> tuple[int, int, int]:
    """A stored two-question exam: (exam id, q1 id, q2 id)."""
    return _exam(client, course_id)


def _start(client: TestClient, exam_id: int) -> dict[str, Any]:
    """Start an attempt and return it."""
    response = client.post(f"/mock-exams/{exam_id}/attempts")
    assert response.status_code == 201, response.text
    return response.json()


def _submit(client: TestClient, attempt_id: int, answers: dict[int, list]) -> Any:
    """Submit answers keyed by question id."""
    return client.post(f"/mock-exam-attempts/{attempt_id}/submit", json={"answers": answers})


def test_public_exam_hides_every_key(client: TestClient, exam: tuple[int, int, int]) -> None:
    """GET /mock-exams/{id} shows parts without keys and resolves the shared table."""
    exam_id, q1, _ = exam
    body = client.get(f"/mock-exams/{exam_id}").json()

    assert not field_names(body) & KEY_FIELDS
    first, second = body["questions"]
    assert [s["id"] for s in second["shared_stimuli"]] == ["s1", "t1"]
    assert (second["shared_stimulus_from_id"], second["shared_stimulus_from_position"]) == (q1, 1)
    assert (second["choice_mode"], first["shared_stimuli"]) == ("choose_k", [])


def test_list_and_delete(client: TestClient, course_id: int, exam: tuple[int, int, int]) -> None:
    """The course list counts questions and attempts; delete removes the exam."""
    exam_id = exam[0]
    started = _start(client, exam_id)
    [summary] = client.get(f"/courses/{course_id}/mock-exams").json()
    assert (summary["question_count"], summary["attempt_count"]) == (2, 1)
    assert (summary["active_attempt_id"], summary["best_capped_points"]) == (started["id"], None)

    assert client.delete(f"/mock-exams/{exam_id}").status_code == 204
    assert client.get(f"/mock-exams/{exam_id}").status_code == 404
    assert client.get(f"/mock-exam-attempts/{started['id']}").status_code == 404


def test_attempt_in_progress_shows_no_results(
    client: TestClient, exam: tuple[int, int, int]
) -> None:
    """A started attempt comes back with the public exam and nothing graded."""
    started = _start(client, exam[0])
    detail = client.get(f"/mock-exam-attempts/{started['id']}").json()

    assert detail["status"] == "in_progress" and detail["max_points"] == CAP
    assert (detail["answers"], detail["question_results"], detail["topic_scores"]) == ({}, [], [])
    assert not field_names(detail) & KEY_FIELDS
    assert [a["id"] for a in client.get(f"/mock-exams/{exam[0]}/attempts").json()] == [
        started["id"]
    ]


def test_submit_grades_caps_and_reveals(client: TestClient, exam: tuple[int, int, int]) -> None:
    """Right choice and final answers earn 4 + 4 + 4 = 12, over the cap: the score is capped."""
    exam_id, q1, q2 = exam
    attempt = _start(client, exam_id)
    choice = {"answer_type": "choice", "part_id": "a", "chosen_index": 1}
    final = {"answer_type": "final", "part_id": "b", "value": "7"}
    sub = {"answer_type": "final", "part_id": "d1", "value": "7"}

    response = _submit(
        client, attempt["id"], {q1: [choice, final], q2: [sub, {**sub, "part_id": "d2"}]}
    )

    assert response.status_code == 200, response.text
    body = response.json()
    assert (body["status"], body["earned_points"], body["capped_points"]) == ("submitted", 12, CAP)
    assert body["max_points"] == CAP
    assert body["topic_scores"] == [{"topic": "Knapsack", "earned_points": 12, "max_points": 18}]
    first = body["question_results"][0]
    assert first["part_results"][2]["model_solution"] == "Exchange argument"
    assert _submit(client, attempt["id"], {}).status_code == 409


def test_submit_rejects_answers_that_do_not_fit(
    client: TestClient, exam: tuple[int, int, int]
) -> None:
    """An option the part does not have is a grading 422; an unknown question is a 422 too."""
    exam_id, q1, _ = exam
    attempt = _start(client, exam_id)
    bad = {"answer_type": "choice", "part_id": "a", "chosen_index": 4}

    response = _submit(client, attempt["id"], {q1: [bad]})
    assert response.status_code == 422
    assert response.json()["detail"]["code"] == "choice_out_of_range"
    assert _submit(client, attempt["id"], {999: []}).status_code == 422
    assert _submit(client, attempt["id"], {0: []}).status_code == 422
    too_many = {n: [] for n in range(1, TEMPLATE_QUESTIONS_MAX + 2)}
    assert _submit(client, attempt["id"], too_many).status_code == 422
    detail = client.get(f"/mock-exam-attempts/{attempt['id']}").json()
    assert detail["status"] == "in_progress"


def test_rubric_ticks_regrade_after_submit(client: TestClient, exam: tuple[int, int, int]) -> None:
    """Ticks before submitting are a 409; after it they add points, and the total is capped."""
    exam_id, q1, _ = exam
    attempt = _start(client, exam_id)
    url = f"/mock-exam-attempts/{attempt['id']}/rubric"
    ticks = {
        "question_id": q1,
        "rubric": [{"answer_type": "rubric", "part_id": "c", "ticked": ["r1"]}],
    }
    assert client.patch(url, json=ticks).status_code == 409

    choice = {"answer_type": "choice", "part_id": "a", "chosen_index": 1}
    final = {"answer_type": "final", "part_id": "b", "value": "7"}
    submitted = _submit(client, attempt["id"], {q1: [choice, final]}).json()
    assert (submitted["earned_points"], submitted["capped_points"]) == (8, 8)
    response = client.patch(url, json=ticks)

    assert response.status_code == 200, response.text
    body = response.json()
    assert (body["earned_points"], body["capped_points"]) == (11, CAP)
    assert body["question_results"][0]["earned_points"] == 11
    assert body["topic_scores"][0]["earned_points"] == 11
    unknown = {**ticks, "rubric": [{**ticks["rubric"][0], "ticked": ["r9"]}]}
    assert client.patch(url, json=unknown).json()["detail"]["code"] == "unknown_rubric_items"


def test_save_part_copies_it_with_shared_stimulus_and_grounding(
    client: TestClient, course_id: int, exam: tuple[int, int, int]
) -> None:
    """q2's container part becomes a practice question with only the table it shows."""
    exam_id, _, q2 = exam
    url = f"/mock-exams/{exam_id}/questions/{q2}/parts/d/save-to-practice"

    response = client.post(url)

    assert response.status_code == 201, response.text
    body = response.json()
    assert (body["prompt"], body["topic"], body["course_id"]) == ("Same bag", "Knapsack", course_id)
    assert [s["id"] for s in body["stimuli"]] == ["s1"]
    [part] = body["parts"]
    assert [sub["id"] for sub in part["sub_parts"]] == ["d1", "d2"]
    assert part["sub_parts"][0]["grounding"]["quote"] == "q"
    assert body["lecture_id"] is not None and body["choose_k"] is None
    assert body["source"] == "mock_exam"
    stored = client.get(f"/questions/{body['id']}").json()
    assert stored["parts"][0]["sub_parts"][0]["final_key"]["value"] == 7
    assert client.post(url.replace("/parts/d/", "/parts/d1/")).status_code == 404
    assert client.post(url.replace(f"/{q2}/", "/999/")).status_code == 404


@pytest.mark.parametrize("reuse", ["none", "same_course", "other_course"])
def test_save_part_works_after_its_lecture_is_deleted(
    client: TestClient, course_id: int, exam: tuple[int, int, int], reuse: str
) -> None:
    """The copy keeps the part without its link, even when another lecture took the old id."""
    exam_id, _, q2 = exam
    [lecture] = client.get(f"/courses/{course_id}/lectures").json()
    assert client.delete(f"/lectures/{lecture['id']}").status_code == 204
    if reuse != "none":
        body = {"name": "B", "code": "B", "semester": "2027A"}
        other = client.post("/courses", json=body).json()["id"]
        target = course_id if reuse == "same_course" else other
        assert add_lecture(engine_of(client), target, ["unrelated"]) == lecture["id"]

    response = client.post(f"/mock-exams/{exam_id}/questions/{q2}/parts/d/save-to-practice")

    assert response.status_code == 201, response.text
    body = response.json()
    assert body["lecture_id"] is None
    assert [sub["grounding"] for sub in body["parts"][0]["sub_parts"]] == [None, None]
