"""Migration 0013: rows seeded before the flag existed become protected, all others do not."""

from fastapi.testclient import TestClient

from app.main import create_app
from app.migrate import upgrade_database
from app.models.mock_exam import MockExam
from app.seed import DEMO_COURSE
from tests.conftest import COURSE
from tests.migration_helpers import add_rows, columns_of, count_of, engine_for, migrate_to, rows_of

DEMO_TABLES = ("course", "lecture", "material", "task", "question", "examtemplate", "mockexam")
TRANSCRIPT = b"**[00:00:01] lecturer:** my own lecture\n"
# A visitor's exam: a copy of the seeded one, dated by the server when it was generated.
OWN_EXAM = (
    "INSERT INTO mockexam (course_id, template_id, title, duration_minutes, total_points,"
    " cap_points, rules, warnings, created_at) SELECT course_id, template_id, 'mine',"
    " duration_minutes, total_points, cap_points, rules, warnings, '2099-01-01 10:00:00.000000'"
    f" FROM {MockExam.__tablename__}"
)


def test_0013_marks_exactly_the_seeded_rows(db_url: str) -> None:
    """A seeded database with a visitor's rows beside the seed gets back the marks it had."""
    with TestClient(create_app(db_url, start_workers=False)) as client:
        demo = client.get("/courses").json()[0]["id"]
        client.post("/courses", json={**COURSE, "code": DEMO_COURSE.code})
        task = client.post(f"/courses/{demo}/tasks", json={"title": "mine"})
        lecture = client.post(
            f"/courses/{demo}/lectures/import", files={"file": ("mine.transcript.md", TRANSCRIPT)}
        )
        assert (task.status_code, lecture.status_code) == (201, 201)
    with engine_for(db_url) as engine:
        add_rows(engine, OWN_EXAM)
        marks = {t: rows_of(engine, f"SELECT id, is_demo FROM {t}") for t in DEMO_TABLES}
        for table in ("course", "lecture", "task", "mockexam"):
            assert {mark for _, mark in marks[table]} == {0, 1}

        migrate_to(engine, "0012", down=True)
        assert all("is_demo" not in columns_of(engine, table) for table in DEMO_TABLES)
        assert all(count_of(engine, table) == len(rows) for table, rows in marks.items())

        upgrade_database(engine)
        assert {t: rows_of(engine, f"SELECT id, is_demo FROM {t}") for t in DEMO_TABLES} == marks
