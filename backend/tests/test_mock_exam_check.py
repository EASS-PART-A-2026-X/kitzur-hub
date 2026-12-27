"""Checking a running attempt's answers: every unreadable one, by the rule the submit uses."""

import pytest
from fastapi.testclient import TestClient

from tests.stored_exam import FINAL_RIGHT, start, store_exam, submit

UNREADABLE = {**FINAL_RIGHT, "value": "seven-ish"}


@pytest.fixture
def exam(client: TestClient, course_id: int) -> tuple[int, int, int]:
    """A stored two-question exam: (exam id, q1 id, q2 id)."""
    return store_exam(client, course_id)


def test_check_lists_every_unreadable_answer(
    client: TestClient, exam: tuple[int, int, int]
) -> None:
    """Both questions' typos come back together, each naming its question and part."""
    exam_id, q1, q2 = exam
    attempt = start(client, exam_id)
    answers = {q1: [UNREADABLE], q2: [{**UNREADABLE, "part_id": "d1"}, UNREADABLE]}

    response = client.post(f"/mock-exam-attempts/{attempt['id']}/check", json={"answers": answers})

    assert response.status_code == 200, response.text
    found = [(p["question_id"], p["part_id"], p["code"]) for p in response.json()]
    assert found == [
        (q1, "b", "number_invalid"),
        (q2, "d1", "number_invalid"),
        (q2, "b", "number_invalid"),
    ]
    rejected = submit(client, attempt["id"], answers)
    assert (rejected.status_code, rejected.json()["detail"]) == (422, response.json()[0])


def test_check_says_nothing_about_a_readable_wrong_answer(
    client: TestClient, exam: tuple[int, int, int]
) -> None:
    """A wrong number passes like a right one, and the attempt stays open and unsaved."""
    exam_id, q1, _ = exam
    attempt = start(client, exam_id)
    url = f"/mock-exam-attempts/{attempt['id']}"

    response = client.post(f"{url}/check", json={"answers": {q1: [{**FINAL_RIGHT, "value": "8"}]}})

    assert (response.status_code, response.json()) == (200, [])
    assert client.get(url).json() == attempt


def test_check_refuses_what_the_submit_refuses(
    client: TestClient, exam: tuple[int, int, int]
) -> None:
    """Unknown attempt 404, unknown question 422, submitted attempt 409."""
    exam_id, _, _ = exam
    attempt = start(client, exam_id)
    url = f"/mock-exam-attempts/{attempt['id']}/check"
    assert client.post("/mock-exam-attempts/999/check", json={"answers": {}}).status_code == 404
    assert client.post(url, json={"answers": {999: []}}).status_code == 422
    submit(client, attempt["id"], {})
    assert client.post(url, json={"answers": {}}).status_code == 409
