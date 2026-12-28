"""Stage 3.8a: mock exam and attempt routes, key redaction, grading, rubric ticks and practice."""

import pytest
from fastapi.testclient import TestClient
from kitzur_contracts.limits import TEMPLATE_QUESTIONS_MAX
from sqlmodel import Session

from app.models.mock_exam import MockExam, MockExamQuestion
from tests.answer_keys import KEY_FIELDS, field_names
from tests.app_helpers import add_lecture, engine_of
from tests.stored_exam import (
    CAP,
    CHOICE_RIGHT,
    FINAL_RIGHT,
    start,
    store_exam,
    submit,
    ticks_body,
)


@pytest.fixture
def exam(client: TestClient, course_id: int) -> tuple[int, int, int]:
    """A stored two-question exam: (exam id, q1 id, q2 id)."""
    return store_exam(client, course_id)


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
    started = start(client, exam_id)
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
    started = start(client, exam[0])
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
    attempt = start(client, exam_id)
    sub = {**FINAL_RIGHT, "part_id": "d1"}

    response = submit(
        client,
        attempt["id"],
        {q1: [CHOICE_RIGHT, FINAL_RIGHT], q2: [sub, {**sub, "part_id": "d2"}]},
    )

    assert response.status_code == 200, response.text
    body = response.json()
    assert (body["status"], body["earned_points"], body["capped_points"]) == ("submitted", 12, CAP)
    assert body["max_points"] == CAP
    assert body["topic_scores"] == [{"topic": "Knapsack", "earned_points": 12, "max_points": 18}]
    first = body["question_results"][0]
    assert first["part_results"][2]["model_solution"] == "Exchange argument"
    assert submit(client, attempt["id"], {}).status_code == 409


def test_submit_rejects_answers_that_do_not_fit(
    client: TestClient, exam: tuple[int, int, int]
) -> None:
    """An option the part does not have is a grading 422; an unknown question is a 422 too."""
    exam_id, q1, _ = exam
    attempt = start(client, exam_id)
    bad = {"answer_type": "choice", "part_id": "a", "chosen_index": 4}

    response = submit(client, attempt["id"], {q1: [bad]})
    assert response.status_code == 422
    detail = response.json()["detail"]
    assert (detail["code"], detail["question_id"]) == ("choice_out_of_range", q1)
    assert submit(client, attempt["id"], {999: []}).status_code == 422
    assert submit(client, attempt["id"], {0: []}).status_code == 422
    too_many = {n: [] for n in range(1, TEMPLATE_QUESTIONS_MAX + 2)}
    assert submit(client, attempt["id"], too_many).status_code == 422
    detail = client.get(f"/mock-exam-attempts/{attempt['id']}").json()
    assert detail["status"] == "in_progress"


def test_rubric_ticks_regrade_after_submit(client: TestClient, exam: tuple[int, int, int]) -> None:
    """Ticks before submitting are a 409; after it they add points, and the total is capped."""
    exam_id, q1, _ = exam
    attempt = start(client, exam_id)
    url = f"/mock-exam-attempts/{attempt['id']}/rubric"
    ticks = ticks_body(q1)
    assert client.patch(url, json=ticks).status_code == 409

    submitted = submit(client, attempt["id"], {q1: [CHOICE_RIGHT, FINAL_RIGHT]}).json()
    assert (submitted["earned_points"], submitted["capped_points"]) == (8, 8)
    response = client.patch(url, json=ticks)

    assert response.status_code == 200, response.text
    body = response.json()
    assert (body["earned_points"], body["capped_points"]) == (11, CAP)
    assert body["question_results"][0]["earned_points"] == 11
    assert body["topic_scores"][0]["earned_points"] == 11
    unknown = {**ticks, "rubric": [{**ticks["rubric"][0], "ticked": ["r9"]}]}
    detail = client.patch(url, json=unknown).json()["detail"]
    assert (detail["code"], detail["question_id"]) == ("unknown_rubric_items", q1)


def test_a_bad_answer_names_its_question_when_part_ids_repeat(
    client: TestClient, exam: tuple[int, int, int]
) -> None:
    """Both questions have a part ``b``; the 422 points at the one that cannot be read."""
    exam_id, q1, q2 = exam
    attempt = start(client, exam_id)

    response = submit(
        client, attempt["id"], {q1: [FINAL_RIGHT], q2: [{**FINAL_RIGHT, "value": "abc"}]}
    )

    assert response.status_code == 422
    detail = response.json()["detail"]
    assert (detail["code"], detail["question_id"], detail["part_id"]) == ("number_invalid", q2, "b")


def test_start_returns_the_attempt_in_progress(
    client: TestClient, exam: tuple[int, int, int]
) -> None:
    """Starting again resumes; after the submit a new attempt starts."""
    first = start(client, exam[0])
    assert start(client, exam[0]) == first
    assert submit(client, first["id"], {}).status_code == 200
    assert start(client, exam[0])["id"] != first["id"]


def test_lecture_quotes_stay_hidden_until_the_submit(
    client: TestClient, exam: tuple[int, int, int]
) -> None:
    """A quote may state the answer: only its place in the lecture shows before submitting."""

    def grounding(exam_body: dict) -> dict:
        """Return the grounding of q2's first sub-part."""
        return exam_body["questions"][1]["parts"][0]["sub_parts"][0]["grounding"]

    started = start(client, exam[0])
    url = f"/mock-exam-attempts/{started['id']}"
    hidden = [client.get(f"/mock-exams/{exam[0]}").json(), started["exam"]]
    hidden.append(client.get(url).json()["exam"])
    assert [(g["quote"], g["timestamp"]) for g in map(grounding, hidden)] == [(None, "00:00")] * 3

    submitted = submit(client, started["id"], {}).json()
    ticked = client.patch(f"{url}/rubric", json=ticks_body(exam[1])).json()
    shown = [submitted["exam"], ticked["exam"], client.get(url).json()["exam"]]
    assert [grounding(body)["quote"] for body in shown] == ["q"] * 3


def test_fully_graded_once_the_rubric_is_ticked(
    client: TestClient, exam: tuple[int, int, int]
) -> None:
    """A submitted score stays partial until its rubric part is ticked, even with no ticks."""
    exam_id, q1, _ = exam

    def listed() -> bool:
        """Return ``fully_graded`` as the exam card reads it."""
        [summary] = client.get(f"/mock-exams/{exam_id}/attempts").json()
        return summary["fully_graded"]

    attempt = start(client, exam_id)
    assert listed() is False
    submit(client, attempt["id"], {})
    assert listed() is False
    client.patch(f"/mock-exam-attempts/{attempt['id']}/rubric", json=ticks_body(q1, []))
    assert listed() is True


def test_a_choose_k_question_at_full_marks_is_fully_graded(
    client: TestClient, course_id: int
) -> None:
    """The rubric part a student skipped under "choose 1" cannot add points, so nothing is open."""
    exam_id, q1, q2 = store_exam(client, course_id)
    with Session(engine_of(client)) as session:
        first, second = session.get_one(MockExamQuestion, q1), session.get_one(MockExamQuestion, q2)
        items = [item.model_copy(update={"points": 2.0}) for item in first.parts[2].rubric]
        proof = first.parts[2].model_copy(update={"points": 4.0, "rubric": items})
        first.parts, second.parts = first.parts[:2], [proof, second.parts[1]]
        session.add_all([first, second])
        session.commit()
    attempt = start(client, exam_id)

    assert submit(client, attempt["id"], {q2: [FINAL_RIGHT]}).json()["fully_graded"] is True


def test_a_skipped_rubric_part_that_cannot_win_leaves_the_score_final(
    client: TestClient, course_id: int
) -> None:
    """Under "choose 1", ticks worth 1 point cannot beat the 2 points already counted."""
    exam_id, q1, q2 = store_exam(client, course_id)
    with Session(engine_of(client)) as session:
        first, second = session.get_one(MockExamQuestion, q1), session.get_one(MockExamQuestion, q2)
        item = first.parts[2].rubric[0].model_copy(update={"points": 1.0})
        proof = first.parts[2].model_copy(update={"points": 1.0, "rubric": [item]})
        first.parts, second.parts = first.parts[:2], [second.parts[0], proof]
        session.add_all([first, second])
        session.commit()
    attempt = start(client, exam_id)

    half = submit(client, attempt["id"], {q2: [{**FINAL_RIGHT, "part_id": "d1"}]}).json()

    assert (half["question_results"][1]["earned_points"], half["fully_graded"]) == (2, True)
    [listed] = client.get(f"/mock-exams/{exam_id}/attempts").json()
    assert listed["fully_graded"] is True


@pytest.mark.parametrize(("cap", "final"), [(8.0, True), (8.5, False)])
def test_a_score_at_the_cap_is_final_with_the_rubric_unticked(
    client: TestClient, course_id: int, cap: float, final: bool
) -> None:
    """8 earned points at a cap of 8 cannot rise, so the open rubric keeps nothing partial."""
    exam_id, q1, _ = store_exam(client, course_id)
    with Session(engine_of(client)) as session:
        exam = session.get_one(MockExam, exam_id)
        exam.cap_points = cap
        session.add(exam)
        session.commit()
    attempt = start(client, exam_id)

    result = submit(client, attempt["id"], {q1: [CHOICE_RIGHT, FINAL_RIGHT]}).json()

    assert (result["capped_points"], result["fully_graded"]) == (8, final)
    [listed] = client.get(f"/mock-exams/{exam_id}/attempts").json()
    assert listed["fully_graded"] is final


def test_save_part_copies_it_with_shared_stimulus_and_grounding(
    client: TestClient, course_id: int, exam: tuple[int, int, int]
) -> None:
    """q2's container part becomes a practice question with only the table it shows."""
    exam_id, _, q2 = exam
    url = f"/mock-exams/{exam_id}/questions/{q2}/parts/d/save-to-practice"

    response = client.post(url)

    assert response.status_code == 201, response.text
    body = response.json()
    assert body["prompt"] == "Pack the bag\n\nSame bag"
    assert (body["topic"], body["course_id"]) == ("Knapsack", course_id)
    assert [s["id"] for s in body["stimuli"]] == ["s1"]
    [part] = body["parts"]
    assert [sub["id"] for sub in part["sub_parts"]] == ["d1", "d2"]
    assert part["sub_parts"][0]["grounding"]["quote"] is None
    assert body["lecture_id"] is not None and body["choose_k"] is None
    assert body["source"] == "mock_exam"
    stored = client.get(f"/questions/{body['id']}").json()
    assert stored["parts"][0]["sub_parts"][0]["grounding"]["quote"] == "q"
    assert stored["parts"][0]["sub_parts"][0]["final_key"]["value"] == 7
    assert client.post(url).json() == body
    assert client.post(url.replace("/parts/d/", "/parts/b/")).json()["id"] != body["id"]
    assert len(client.get(f"/courses/{course_id}/questions").json()) == 2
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
