"""Ask route checks: one active question per course, validation, queue limit and filters."""

from fastapi.testclient import TestClient

from app.main import create_app
from app.queue.settings import QueueSettings
from tests.ask_helpers import QUESTION, FakeAI
from tests.conftest import COURSE
from tests.fake_ai import use_ai


def test_second_question_while_one_is_active_is_409(client: TestClient, course_id: int) -> None:
    """One paid answer at a time per course, even from a second tab; other courses are free."""
    use_ai(client, FakeAI())
    other = client.post("/courses", json={**COURSE, "code": "OTHER"}).json()["id"]

    assert client.post(f"/courses/{course_id}/ask", json={"question": QUESTION}).status_code == 202
    second = client.post(f"/courses/{course_id}/ask", json={"question": QUESTION})
    assert second.status_code == 409
    assert client.post(f"/courses/{other}/ask", json={"question": QUESTION}).status_code == 202


def test_lecture_id_must_be_positive(client: TestClient, course_id: int) -> None:
    """The optional lecture scope is bounded like every request field."""
    use_ai(client, FakeAI())
    response = client.post(
        f"/courses/{course_id}/ask", json={"question": QUESTION, "lecture_id": 0}
    )
    assert response.status_code == 422


def test_full_queue_is_429(db_url: str) -> None:
    """A full queue rejects the question with Retry-After instead of queueing it."""
    app = create_app(
        db_url, seed_demo=False, start_workers=False, queue_settings=QueueSettings(queue_max=1)
    )
    with TestClient(app) as client:
        use_ai(client, FakeAI())
        course_id = client.post("/courses", json=COURSE).json()["id"]
        url = f"/courses/{course_id}/ask"

        assert client.post(url, json={"question": QUESTION}).status_code == 202
        response = client.post(url, json={"question": QUESTION})

        assert response.status_code == 429
        assert response.headers["Retry-After"] == "5"


def test_jobs_filter_by_kind(client: TestClient, course_id: int) -> None:
    """The Ask tab lists only this course's ask jobs."""
    use_ai(client, FakeAI())
    asked = client.post(f"/courses/{course_id}/ask", json={"question": QUESTION}).json()["id"]
    client.post("/jobs/general-answer", json={"question": QUESTION})

    listed = client.get("/jobs", params={"course_id": course_id, "kind": "ask_lecture"}).json()

    assert [job["id"] for job in listed] == [asked]
    assert len(client.get("/jobs").json()) == 2
