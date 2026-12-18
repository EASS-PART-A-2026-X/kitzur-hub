"""GET /calendar: dated tasks and exam dates across courses, sorted, with a course filter."""

from fastapi.testclient import TestClient

from tests.conftest import COURSE

OTHER = {"name": "Algorithms 1", "code": "ALG-1", "semester": "2027A"}


def add_course(client: TestClient, body: dict, exam_date: str | None = None) -> int:
    """Create a course, optionally with an exam date, and return its id."""
    return client.post("/courses", json={**body, "exam_date": exam_date}).json()["id"]


def add_task(client: TestClient, course_id: int, title: str, due_at: str | None = None) -> int:
    """Create a task, optionally with a deadline, and return its id."""
    body = {"title": title, "due_at": due_at, "weight_pct": 10}
    return client.post(f"/courses/{course_id}/tasks", json=body).json()["id"]


def test_empty_calendar(client: TestClient) -> None:
    """Without courses the calendar is empty."""
    response = client.get("/calendar")
    assert response.status_code == 200
    assert response.json() == []


def test_lists_dated_tasks_and_exams_in_order(client: TestClient) -> None:
    """Undated tasks are left out; exams open their day; items sort by day then time."""
    eass = add_course(client, COURSE, exam_date="2027-02-10")
    alg = add_course(client, OTHER)
    late = add_task(client, eass, "EX3", "2027-02-10T23:59:00")
    add_task(client, eass, "undated")
    early = add_task(client, alg, "HW1", "2027-01-05T12:00:00")

    items = client.get("/calendar").json()

    assert [item["id"] for item in items] == [f"task-{early}", f"exam-{eass}", f"task-{late}"]
    exam = items[1]
    assert exam["kind"] == "exam"
    assert exam["title"] == COURSE["name"]
    assert exam["date"] == "2027-02-10"
    assert exam["due_at"] is None
    assert exam["task_id"] is None
    task = items[0]
    assert task["kind"] == "task"
    assert task["course_code"] == OTHER["code"]
    assert task["date"] == "2027-01-05"
    assert task["due_at"] == "2027-01-05T12:00:00"
    assert task["task_id"] == early
    assert task["task_kind"] == "other"
    assert task["task_status"] == "todo"
    assert task["weight_pct"] == 10


def test_course_filter(client: TestClient) -> None:
    """``course_id`` keeps only that course's tasks and exam."""
    eass = add_course(client, COURSE, exam_date="2027-02-10")
    alg = add_course(client, OTHER, exam_date="2027-02-20")
    add_task(client, eass, "EX3", "2027-01-10T23:59:00")
    hw = add_task(client, alg, "HW1", "2027-01-05T12:00:00")

    items = client.get("/calendar", params={"course_id": alg}).json()

    assert [item["id"] for item in items] == [f"task-{hw}", f"exam-{alg}"]
    assert {item["course_id"] for item in items} == {alg}


def test_unknown_course_is_404(client: TestClient) -> None:
    """Filtering by a course that does not exist is a 404."""
    assert client.get("/calendar", params={"course_id": 999}).status_code == 404
