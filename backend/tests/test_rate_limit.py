"""Server-wide hourly AI limits: 429 ``resource_exhausted`` with retry hints, across restarts."""

from collections.abc import Iterator

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlmodel import Session, select

from app.main import create_app
from app.models.job import JobUsage
from app.queue.settings import QueueSettings
from tests.app_helpers import engine_of
from tests.conftest import COURSE, FakeClock
from tests.fake_ai import healthy, refused, use_ai
from tests.lecture_analysis_helpers import TRANSCRIPT, add_transcript

WINDOW = 3600
AI_CALLS = 3
SUMMARIES = 2
SETTINGS = QueueSettings(
    queue_max=100,
    rate_limit_window_seconds=WINDOW,
    ai_calls_per_window=AI_CALLS,
    summaries_per_window=SUMMARIES,
)
GENERAL = ("/jobs/general-answer", {"question": "מה זה BFS?"})
ASK = {"question": "מה זה Docker?"}
PRACTICE = {"count": 2}
STEP_SECONDS = 600


def open_client(db_url: str, clock: FakeClock) -> TestClient:
    """Build an unstarted client with tight limits, the fake clock and no workers."""
    app = create_app(
        db_url, seed_demo=False, start_workers=False, queue_settings=SETTINGS, clock=clock
    )
    return TestClient(app)


@pytest.fixture
def clock() -> FakeClock:
    """Return a fresh fake clock."""
    return FakeClock()


@pytest.fixture
def limited(db_url: str, clock: FakeClock) -> Iterator[TestClient]:
    """Yield a client with tight limits and a healthy fake AI service."""
    with open_client(db_url, clock) as client:
        use_ai(client, healthy)
        yield client


def new_course(client: TestClient, code: str) -> int:
    """Create a course with a unique code and return its id."""
    return client.post("/courses", json={**COURSE, "code": code}).json()["id"]


def general(client: TestClient) -> httpx.Response:
    """Post one general-answer question."""
    return client.post(GENERAL[0], json=GENERAL[1])


def assert_exhausted(response: httpx.Response, scope: str, limit: int, retry_after: int) -> None:
    """Check the 429 body and headers of a used-up limit."""
    assert response.status_code == 429, response.text
    detail = response.json()["detail"]
    assert detail["code"] == "resource_exhausted"
    assert detail["scope"] == scope
    assert detail["limit"] == limit
    assert detail["window_seconds"] == WINDOW
    assert detail["retry_after_seconds"] == retry_after
    assert str(limit) in detail["message"]
    assert response.headers["Retry-After"] == str(retry_after)
    assert response.headers["X-RateLimit-Limit"] == str(limit)
    assert response.headers["X-RateLimit-Remaining"] == "0"
    assert int(response.headers["X-RateLimit-Reset"]) > 0


def test_ai_cap_counts_every_ai_route(limited: TestClient, clock: FakeClock) -> None:
    """Mixed AI routes share one hourly cap; the next call is 429 ``ai_calls``."""
    first, second = new_course(limited, "A-1"), new_course(limited, "A-2")
    add_transcript(engine_of(limited), second, TRANSCRIPT, title="שיעור 1")
    assert general(limited).status_code == 202
    clock.advance(STEP_SECONDS)
    assert limited.post(f"/courses/{first}/ask", json=ASK).status_code == 202
    clock.advance(STEP_SECONDS)
    url = f"/courses/{second}/practice/generate"
    assert limited.post(url, json=PRACTICE).status_code == 202

    for response in (general(limited), limited.post(f"/courses/{second}/ask", json=ASK)):
        assert_exhausted(response, "ai_calls", AI_CALLS, WINDOW - 2 * STEP_SECONDS)
    reset = int(general(limited).headers["X-RateLimit-Reset"])
    assert reset == int(clock.now.timestamp()) + WINDOW - 2 * STEP_SECONDS


def test_summary_cap_leaves_other_ai_calls_open(limited: TestClient) -> None:
    """Lecture analyses have their own smaller cap; general answers still go through."""
    course_id = new_course(limited, "S-1")
    lectures = [
        add_transcript(engine_of(limited), course_id, TRANSCRIPT, title=f"שיעור {i}")
        for i in range(SUMMARIES + 1)
    ]
    for lecture_id in lectures[:SUMMARIES]:
        assert limited.post(f"/lectures/{lecture_id}/analyze").status_code == 202

    response = limited.post(f"/lectures/{lectures[-1]}/analyze")

    assert_exhausted(response, "lecture_summaries", SUMMARIES, WINDOW)
    assert general(limited).status_code == 202


def test_window_slides_and_frees_quota(limited: TestClient, clock: FakeClock) -> None:
    """``Retry-After`` counts down to the oldest call leaving the window, then calls pass again."""
    for _ in range(AI_CALLS):
        assert general(limited).status_code == 202
        clock.advance(STEP_SECONDS)
    assert_exhausted(general(limited), "ai_calls", AI_CALLS, WINDOW - AI_CALLS * STEP_SECONDS)

    clock.advance(WINDOW - AI_CALLS * STEP_SECONDS - 1)
    assert_exhausted(general(limited), "ai_calls", AI_CALLS, 1)
    clock.advance(1)
    assert general(limited).status_code == 202
    assert_exhausted(general(limited), "ai_calls", AI_CALLS, STEP_SECONDS)


def test_quota_survives_a_restart(db_url: str, clock: FakeClock) -> None:
    """The count lives in the database, so a restarted app still refuses."""
    with open_client(db_url, clock) as client:
        use_ai(client, healthy)
        for _ in range(AI_CALLS):
            assert general(client).status_code == 202
    with open_client(db_url, clock) as client:
        use_ai(client, healthy)
        assert_exhausted(general(client), "ai_calls", AI_CALLS, WINDOW)


def test_refused_requests_do_not_use_quota(limited: TestClient, clock: FakeClock) -> None:
    """404, 409, 422, 503 and 429 answers queue nothing, so the full quota stays usable."""
    course_id = new_course(limited, "R-1")
    assert limited.post("/courses/99/ask", json=ASK).status_code == 404
    assert limited.post(GENERAL[0], json={"question": ""}).status_code == 422
    assert limited.post(f"/courses/{course_id}/ask", json=ASK).status_code == 202
    for _ in range(AI_CALLS):
        assert limited.post(f"/courses/{course_id}/ask", json=ASK).status_code == 409
    use_ai(limited, refused)
    assert general(limited).status_code == 503
    use_ai(limited, healthy)

    for _ in range(AI_CALLS - 1):
        assert general(limited).status_code == 202
    for _ in range(AI_CALLS):
        assert general(limited).status_code == 429
    clock.advance(WINDOW)
    for _ in range(AI_CALLS):
        assert general(limited).status_code == 202


def test_deleting_the_course_gives_no_quota_back(limited: TestClient) -> None:
    """Jobs go away with their course, but the calls they made stay counted."""
    for number in range(AI_CALLS):
        course_id = new_course(limited, f"D-{number}")
        assert limited.post(f"/courses/{course_id}/ask", json=ASK).status_code == 202
        assert limited.delete(f"/courses/{course_id}").status_code == 204
    assert limited.get("/jobs").json() == []

    assert_exhausted(general(limited), "ai_calls", AI_CALLS, WINDOW)


def test_usage_rows_older_than_the_window_are_pruned(limited: TestClient, clock: FakeClock) -> None:
    """The usage table never holds more than one window of calls."""
    assert general(limited).status_code == 202
    clock.advance(WINDOW)
    assert general(limited).status_code == 202

    with Session(engine_of(limited)) as session:
        assert [row.created_at for row in session.exec(select(JobUsage))] == [clock.now]
