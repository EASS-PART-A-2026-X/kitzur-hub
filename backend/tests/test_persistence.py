"""Data survives an app restart, and the seed runs exactly once."""

from datetime import datetime

from fastapi.testclient import TestClient

from app.main import create_app
from app.messages import COURSE_PROTECTED, ITEM_PROTECTED
from app.migrate import upgrade_database
from app.queue.settings import utcnow
from tests.conftest import COURSE
from tests.migration_helpers import add_rows, engine_for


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


def test_demo_courses_cannot_be_deleted(db_url: str) -> None:
    """Deleting a seeded course is 403 and keeps it, also after a rename."""
    with TestClient(create_app(db_url, start_workers=False)) as client:
        courses = client.get("/courses").json()
        for course in courses:
            url = f"/courses/{course['id']}"
            assert client.patch(url, json={"name": "Mine", "code": "X"}).status_code == 200
            response = client.delete(url)
            assert response.status_code == 403
            assert response.json() == {"detail": COURSE_PROTECTED}
            assert client.get(url).json()["lecture_count"] == course["lecture_count"]


def test_seeded_items_cannot_be_deleted(db_url: str) -> None:
    """Every delete route of a seeded item is 403 and keeps the item."""
    with TestClient(create_app(db_url, start_workers=False)) as client:
        eass, algorithms = (f"/courses/{c['id']}" for c in client.get("/courses").json())
        items = {
            "/lectures": f"{eass}/lectures",
            "/tasks": f"{eass}/tasks",
            "/questions": f"{eass}/questions",
            "/materials": f"{algorithms}/materials",
            "/mock-exams": f"{algorithms}/mock-exams",
        }
        urls = [
            f"{route}/{client.get(listing).json()[0]['id']}" for route, listing in items.items()
        ]
        for url in [*urls, f"{algorithms}/exam-template"]:
            response = client.delete(url)
            assert (url, response.status_code) == (url, 403)
            assert response.json() == {"detail": ITEM_PROTECTED}
            assert client.get(url).status_code in (200, 405)
        for listing in items.values():
            assert client.get(listing).json()


def test_items_added_to_a_demo_course_can_be_deleted(db_url: str) -> None:
    """What a visitor adds to a seeded course is theirs to delete."""
    with TestClient(create_app(db_url, start_workers=False)) as client:
        demo = f"/courses/{client.get('/courses').json()[0]['id']}"
        task = client.post(f"{demo}/tasks", json={"title": "mine"}).json()
        transcript = b"**[00:00:01] lecturer:** my own lecture"
        lecture = client.post(
            f"{demo}/lectures/import", files={"file": ("mine.transcript.md", transcript)}
        ).json()
        assert client.delete(f"/tasks/{task['id']}").status_code == 204
        assert client.delete(f"/lectures/{lecture['id']}").status_code == 204


def test_emptied_database_is_not_seeded_again(db_url: str) -> None:
    """The seed belongs to a new database: an emptied one is not filled again by a restart."""
    with TestClient(create_app(db_url, start_workers=False)):
        pass
    with engine_for(db_url) as engine:
        add_rows(engine, "DELETE FROM course")
    with TestClient(create_app(db_url, start_workers=False)) as client:
        assert client.get("/courses").json() == []


def test_seed_runs_after_a_crash_between_migration_and_seed(db_url: str) -> None:
    """A first start that stopped after creating the tables still ends with the demo courses."""
    with engine_for(db_url) as engine:
        upgrade_database(engine)
    with TestClient(create_app(db_url, start_workers=False)) as client:
        assert len(client.get("/courses").json()) == 2


def test_seeded_past_deadlines_are_done(db_url: str) -> None:
    """No demo task starts out overdue."""
    with TestClient(create_app(db_url, start_workers=False)) as client:
        course = client.get("/courses").json()[0]
        tasks = client.get(f"/courses/{course['id']}/tasks").json()
    today = utcnow().date()
    past = [task for task in tasks if datetime.fromisoformat(task["due_at"]).date() < today]
    assert [task["status"] for task in past] == ["done", "done"]
    assert {task["status"] for task in tasks if task not in past} == {"todo"}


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
