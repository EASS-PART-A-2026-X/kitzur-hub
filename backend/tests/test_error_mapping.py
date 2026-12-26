"""Errors several routes raise keep one status, body and header, wherever they come from."""

import logging
from collections.abc import Iterator

import httpx
import pytest
from fastapi.testclient import TestClient

from app.deps import SQLITE_INT_MAX
from app.main import create_app
from app.queue.settings import QueueSettings
from tests.conftest import COURSE
from tests.fake_ai import healthy, refused, use_ai

AI_DOWN = {"detail": "AI service unavailable"}
QUEUE_FULL = {"detail": "Job queue is full, try again soon"}
JOB_ACTIVE = {"detail": "A question in this course is still in progress"}
RETRY_AFTER = "5"
GENERAL = ("/jobs/general-answer", {"question": "מה זה BFS?"})
ASK = {"question": "מה זה Docker?"}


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


def test_course_deleted_during_the_ai_check_is_404(client: TestClient) -> None:
    """The course can go away between the route's check and the enqueue; that is still a 404."""
    course_id = client.post("/courses", json=COURSE).json()["id"]

    def delete_then_answer(request: httpx.Request) -> httpx.Response:
        """Delete the course while the route waits for the health check."""
        assert client.delete(f"/courses/{course_id}").status_code == 204
        return healthy(request)

    use_ai(client, delete_then_answer)
    response = client.post(f"/courses/{course_id}/ask", json=ASK)

    assert response.status_code == 404
    assert response.json() == {"detail": f"Course {course_id} not found"}


def test_ai_outage_is_logged_with_its_reason(
    client: TestClient, caplog: pytest.LogCaptureFixture
) -> None:
    """The 503 text is generic, so the log keeps what went wrong."""
    use_ai(client, refused)
    with caplog.at_level(logging.WARNING, logger="app.errors"):
        client.get("/health/ai")
    assert "AI service health check failed" in caplog.text


@pytest.mark.parametrize(
    "body",
    ['{"name": NaN}', r'{"name": "\ud800"}', r'{"\ud800": 1}'],
    ids=["nan", "lone-surrogate", "surrogate-key"],
)
def test_input_json_cannot_echo_is_a_422(client: TestClient, body: str) -> None:
    """Input that cannot be written back as JSON is refused without repeating it."""
    response = client.post("/courses", content=body, headers={"Content-Type": "application/json"})
    assert response.status_code == 422
    errors = response.json()["detail"]
    assert errors
    assert all("input" not in error for error in errors)


def test_validation_errors_keep_their_context(client: TestClient) -> None:
    """The frontend fills its messages from ``type`` and ``ctx``, so both stay in the 422."""
    error = client.get("/courses", params={"limit": 0}).json()["detail"][0]
    assert (error["type"], error["ctx"]) == ("greater_than_equal", {"ge": 1})


def test_last_event_id_beyond_sqlite_is_a_422(client: TestClient) -> None:
    """A resume point SQLite cannot store is refused before the stream starts."""
    headers = {"Last-Event-ID": str(SQLITE_INT_MAX + 1)}
    assert client.get("/jobs/1/events", headers=headers).status_code == 422


@pytest.mark.parametrize(("path", "body"), [("ask", ASK), ("practice/generate", {"count": 2})])
def test_job_lecture_id_beyond_sqlite_is_a_422(client: TestClient, path: str, body: dict) -> None:
    """The lecture id in a job body has the same upper bound as ids in paths."""
    course_id = client.post("/courses", json=COURSE).json()["id"]
    too_big = {**body, "lecture_id": SQLITE_INT_MAX + 1}
    assert client.post(f"/courses/{course_id}/{path}", json=too_big).status_code == 422


def test_429_schema_names_both_refusals(client: TestClient) -> None:
    """The API schema shows that a full queue and a used-up limit have different bodies."""
    route = client.get("/openapi.json").json()["paths"]["/jobs/general-answer"]["post"]
    schema = route["responses"]["429"]["content"]["application/json"]["schema"]
    assert {ref["$ref"].rsplit("/", 1)[-1] for ref in schema["anyOf"]} == {
        "QueueFullBody",
        "RateLimitBody",
    }
