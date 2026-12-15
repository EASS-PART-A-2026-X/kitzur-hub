"""Data survives an app restart, and the seed runs exactly once."""

from fastapi.testclient import TestClient

from app.main import create_app
from tests.conftest import COURSE


def test_data_survives_restart(db_url: str) -> None:
    """A course written by one app instance is read back by a new one on the same file."""
    with TestClient(create_app(db_url, seed_demo=False)) as first:
        course_id = first.post("/courses", json=COURSE).json()["id"]
    with TestClient(create_app(db_url, seed_demo=False)) as second:
        assert second.get(f"/courses/{course_id}").json()["name"] == COURSE["name"]


def test_seed_is_idempotent(db_url: str) -> None:
    """Starting twice with seeding on still leaves the two demo courses and four EASS tasks."""
    for _ in range(2):
        with TestClient(create_app(db_url)) as client:
            courses = client.get("/courses").json()
    assert [course["code"] for course in courses] == ["EASS", "ALG-101"]
    with TestClient(create_app(db_url)) as client:
        assert len(client.get(f"/courses/{courses[0]['id']}/tasks").json()) == 4


def test_seed_imports_demo_lectures(db_url: str) -> None:
    """The EASS course ships with its two anonymized lectures, dated from the file header."""
    with TestClient(create_app(db_url)) as client:
        course = client.get("/courses").json()[0]
        lectures = client.get(f"/courses/{course['id']}/lectures").json()
        assert course["code"] == "EASS"
        assert [lec["held_on"] for lec in lectures] == ["2026-10-19", "2026-10-26"]
        detail = client.get(f"/lectures/{lectures[0]['id']}").json()
        assert {seg["speaker"] for seg in detail["segments"]} == {"lecturer", "student"}
        questions = client.get(f"/courses/{course['id']}/questions").json()
        assert len(questions) == 15
        assert {q["lecture_id"] for q in questions} == {lec["id"] for lec in lectures} | {None}


def test_seed_shows_every_stimulus_kind_and_answer_type(db_url: str) -> None:
    """The showcase questions cover every stimulus kind, answer type and final format."""
    with TestClient(create_app(db_url)) as client:
        course = client.get("/courses").json()[0]
        questions = client.get(f"/courses/{course['id']}/questions").json()
    kinds = {s["kind"] for q in questions for s in q["stimuli"]}
    leaves = [leaf for q in questions for p in q["parts"] for leaf in (p["sub_parts"] or [p])]
    assert kinds == {"text", "table", "math", "graph", "string"}
    assert {leaf["answer_type"] for leaf in leaves} == {"choice", "final", "rubric"}
    assert {leaf["final_format"] for leaf in leaves} - {None} == {
        "number",
        "sequence",
        "edge_list",
        "exact_string",
    }
    assert any(q["choose_k"] for q in questions)
