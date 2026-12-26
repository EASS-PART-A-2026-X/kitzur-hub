"""Stage 3.10a: lecture analysis routes, the course radar, and the seeded Lecture 1 analysis."""

from collections.abc import Iterator

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from kitzur_contracts.limits import LECTURE_CHUNK_SEGMENTS_MAX, SUMMARY_CHUNK_MAX

from app.main import create_app
from app.queue.settings import QueueSettings
from app.seed import ALG_COURSE
from tests.app_helpers import add_lecture, engine_of
from tests.conftest import COURSE
from tests.fake_ai import healthy, use_ai
from tests.lecture_analysis_helpers import QUIET, TRANSCRIPT, add_transcript, analyze, happy_ai

ACTIVE = {"detail": "This lecture is already being analyzed"}
SEEDED_SECTIONS = 9
SEEDED_HITS = 7


@pytest.fixture
def tight(db_url: str) -> Iterator[TestClient]:
    """Yield a client whose queue holds two jobs, with a healthy fake AI service."""
    app = create_app(
        db_url, seed_demo=False, start_workers=False, queue_settings=QueueSettings(queue_max=2)
    )
    with TestClient(app) as client:
        use_ai(client, healthy)
        yield client


def test_unknown_lecture_or_course_is_404(client: TestClient) -> None:
    """Every route names a missing lecture or course with 404."""
    assert client.post("/lectures/99/analyze").status_code == 404
    assert client.get("/lectures/99/analysis").status_code == 404
    assert client.get("/courses/99/radar").status_code == 404


def test_a_lecture_without_segments_is_422(client: TestClient, course_id: int) -> None:
    """An empty transcript has nothing to analyze."""
    lecture_id = add_transcript(engine_of(client), course_id, [])
    use_ai(client, healthy)
    response = client.post(f"/lectures/{lecture_id}/analyze")
    assert response.status_code == 422
    assert response.json() == {"detail": f"Lecture {lecture_id} has no transcript to analyze"}


def test_a_lecture_with_too_many_chunks_is_422(client: TestClient, course_id: int) -> None:
    """A lecture too long to summarize is refused before a job is queued."""
    lines = ["שורה"] * (LECTURE_CHUNK_SEGMENTS_MAX * SUMMARY_CHUNK_MAX + 1)
    lecture_id = add_lecture(engine_of(client), course_id, lines, index=False)
    use_ai(client, healthy)
    response = client.post(f"/lectures/{lecture_id}/analyze")
    assert response.status_code == 422
    assert f"at most {SUMMARY_CHUNK_MAX}" in response.json()["detail"]
    assert client.get("/jobs").json() == []


def test_ai_down_is_503_and_queues_nothing(client: TestClient, course_id: int) -> None:
    """A stopped AI service refuses the run before a job is queued."""
    lecture_id = add_transcript(engine_of(client), course_id, TRANSCRIPT)
    assert client.post(f"/lectures/{lecture_id}/analyze").status_code == 503
    assert client.get("/jobs", params={"kind": "analyze_lecture"}).json() == []


def test_one_active_analysis_per_lecture(tight: TestClient) -> None:
    """A second run of the same lecture is 409; the queue limit still answers 429."""
    course_id = tight.post("/courses", json=COURSE).json()["id"]
    engine = engine_of(tight)
    first = add_transcript(engine, course_id, TRANSCRIPT)
    second = add_transcript(engine, course_id, QUIET, title="שני")
    third = add_transcript(engine, course_id, QUIET, title="שלישי")

    job = tight.post(f"/lectures/{first}/analyze")
    again = tight.post(f"/lectures/{first}/analyze")
    other = tight.post(f"/lectures/{second}/analyze")
    full = tight.post(f"/lectures/{third}/analyze")

    assert job.status_code == 202
    assert job.json()["kind"] == "analyze_lecture"
    assert job.json()["input"] == {"lecture_id": first}
    assert (again.status_code, again.json()) == (409, ACTIVE)
    assert other.status_code == 202
    assert full.status_code == 429 and full.headers["Retry-After"] == "5"


def test_analysis_before_during_and_after_a_run(client: TestClient, course_id: int) -> None:
    """The analysis reads empty with 200, names the active job, then shows what was saved."""
    lecture_id = add_transcript(engine_of(client), course_id, TRANSCRIPT)
    empty = {
        "lecture_id": lecture_id,
        "summary": None,
        "radar_hits": [],
        "tasks": [],
        "active_job_id": None,
    }
    assert client.get(f"/lectures/{lecture_id}/analysis").json() == empty
    use_ai(client, happy_ai())
    job_id = client.post(f"/lectures/{lecture_id}/analyze").json()["id"]
    assert client.get(f"/lectures/{lecture_id}/analysis").json()["active_job_id"] == job_id
    assert isinstance(client.app, FastAPI)
    assert client.app.state.services.workers.run_once("test-w1") is True

    body = client.get(f"/lectures/{lecture_id}/analysis").json()

    assert body["active_job_id"] is None
    assert body["summary"]["overview"] == "סקירה"
    assert [s["start_sec"] for s in body["summary"]["sections"]] == [0.0, 180.0]
    assert [(h["segment_index"], h["timestamp"]) for h in body["radar_hits"]] == [
        (1, "01:00"),
        (2, "02:00"),
    ]
    assert client.get(f"/courses/{course_id}/questions").json() == []


def test_course_radar_lists_hits_and_topic_weights(client: TestClient, course_id: int) -> None:
    """The course radar names each hit's lecture and weighs topics by their hit counts."""
    assert client.get(f"/courses/{course_id}/radar").json() == {"hits": [], "topic_weights": []}
    lecture_id = add_transcript(engine_of(client), course_id, TRANSCRIPT, title="שיעור 1")
    analyze(client, lecture_id, happy_ai())

    radar = client.get(f"/courses/{course_id}/radar").json()

    assert [(h["lecture_title"], h["timestamp"], h["quote"]) for h in radar["hits"]] == [
        ("שיעור 1", "01:00", "זה יהיה במבחן"),
        ("שיעור 1", "02:00", "שאלה קלאסית במבחן"),
    ]
    [weight] = radar["topic_weights"]
    assert (weight["topic"], weight["hit_count"], weight["weight"]) == ("נוסחת נסיגה", 2, 1.0)


def test_fresh_seed_analyzes_algorithms_lecture_one_only(db_url: str) -> None:
    """Lecture 1 has its summary, radar and three mixed cards; Lectures 2 and 3 have nothing."""
    with TestClient(create_app(db_url, start_workers=False)) as client:
        courses = client.get("/courses").json()
        alg = next(c for c in courses if c["code"] == ALG_COURSE.code)
        one, two, three = client.get(f"/courses/{alg['id']}/lectures").json()
        analyses = [
            client.get(f"/lectures/{lec['id']}/analysis").json() for lec in (one, two, three)
        ]
        cards = client.get(f"/courses/{alg['id']}/questions").json()
        radar = client.get(f"/courses/{alg['id']}/radar").json()
        eass_radar = client.get(f"/courses/{courses[0]['id']}/radar").json()

    first, *rest = analyses
    assert len(first["summary"]["sections"]) == SEEDED_SECTIONS
    assert len(first["radar_hits"]) == SEEDED_HITS
    kinds = {h["signal_kind"] for h in first["radar_hits"]}
    assert {"explicit_exam", "student_qa", "common_trap", "emphasis"} == kinds
    assert all(a["summary"] is None and a["radar_hits"] == [] for a in rest)
    assert sorted(card["parts"][0]["answer_type"] for card in cards) == [
        "choice",
        "choice",
        "choice",
    ]
    assert all(card["lecture_id"] == one["id"] for card in cards)
    assert all(card["parts"][0]["grounding"]["timestamp"] for card in cards)
    assert len(radar["hits"]) == SEEDED_HITS and radar["topic_weights"]
    assert eass_radar == {"hits": [], "topic_weights": []}
