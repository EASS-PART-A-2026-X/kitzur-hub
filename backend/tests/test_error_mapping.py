"""Errors several routes raise keep one status, body and header, wherever they come from."""

from collections.abc import Iterator

import httpx
import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from app.queue.settings import QueueSettings
from tests.conftest import COURSE
from tests.fake_ai import refused, use_ai

AI_DOWN = {"detail": "AI service unavailable"}
QUEUE_FULL = {"detail": "Job queue is full, try again soon"}
JOB_ACTIVE = {"detail": "A question in this course is still in progress"}
RETRY_AFTER = "5"
GENERAL = ("/jobs/general-answer", {"question": "מה זה BFS?"})
ASK = {"question": "מה זה Docker?"}


def healthy(request: httpx.Request) -> httpx.Response:
    """Answer the AI health check; no job runs in these tests."""
    return httpx.Response(200, json={"status": "ok"})


@pytest.fixture
def tight(db_url: str) -> Iterator[TestClient]:
    """Yield a client whose queue holds one job, with a healthy fake AI service."""
    app = create_app(
        db_url, seed_demo=False, start_workers=False, queue_settings=QueueSettings(queue_max=1)
    )
    with TestClient(app) as client:
        use_ai(client, healthy)
        yield client


def test_ai_down_is_503_on_the_health_route(client: TestClient) -> None:
    """The AI health route reports a stopped AI service as 503."""
    use_ai(client, refused)
    response = client.get("/health/ai")
    assert response.status_code == 503
    assert response.json() == AI_DOWN


def test_ai_down_is_503_on_both_enqueue_routes(client: TestClient) -> None:
    """Both enqueue routes check the AI service first and give the same 503."""
    use_ai(client, refused)
    course_id = client.post("/courses", json=COURSE).json()["id"]
    for response in (
        client.post(GENERAL[0], json=GENERAL[1]),
        client.post(f"/courses/{course_id}/ask", json=ASK),
    ):
        assert response.status_code == 503
        assert response.json() == AI_DOWN


def test_full_queue_is_429_on_both_enqueue_routes(tight: TestClient) -> None:
    """A full queue answers 429 with the same body and ``Retry-After`` on both routes."""
    course_id = tight.post("/courses", json=COURSE).json()["id"]
    assert tight.post(GENERAL[0], json=GENERAL[1]).status_code == 202

    for response in (
        tight.post(GENERAL[0], json=GENERAL[1]),
        tight.post(f"/courses/{course_id}/ask", json=ASK),
    ):
        assert response.status_code == 429
        assert response.json() == QUEUE_FULL
        assert response.headers["Retry-After"] == RETRY_AFTER


def test_active_course_question_is_409(client: TestClient) -> None:
    """A second question while the course's first is active answers 409 with its reason."""
    use_ai(client, healthy)
    course_id = client.post("/courses", json=COURSE).json()["id"]
    assert client.post(f"/courses/{course_id}/ask", json=ASK).status_code == 202

    response = client.post(f"/courses/{course_id}/ask", json=ASK)

    assert response.status_code == 409
    assert response.json() == JOB_ACTIVE
