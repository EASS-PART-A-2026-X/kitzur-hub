"""Migration 0008: lecture grounding columns on ``task``, from an EX1-era database."""

from pathlib import Path

from sqlalchemy import Engine, inspect, text
from sqlmodel import SQLModel

from app.migrate import upgrade_database
from tests.test_migrations import (
    EX1_TABLES,
    current_revision,
    engine_for,
    head_revision,
    migrate_to,
)

COURSE_ROW = "INSERT INTO course (id, name, code, semester) VALUES (1, 'Alg', 'ALG-1', '2027A')"
LECTURE_ROW = (
    "INSERT INTO lecture (id, course_id, title, source_format, segments, duration_sec, sha256,"
    " created_at) VALUES (1, 1, 'L1', 'TEXT', '[]', 60.0, 'abc', '2026-12-01 10:00:00')"
)
MANUAL_TASK_ROW = (
    "INSERT INTO task (id, course_id, title, kind, status, origin)"
    " VALUES (1, 1, 'EX1', 'hw', 'todo', 'manual')"
)
LECTURE_TASK_ROW = (
    "INSERT INTO task (id, course_id, title, kind, status, origin, lecture_id, segment_index,"
    " start_sec, quote) VALUES (2, 1, 'HW2', 'hw', 'todo', 'lecture', 1, 3, 120.0, 'הגשה')"
)
NEW_COLUMNS = {"lecture_id", "segment_index", "start_sec", "quote"}


def _ex1_database(tmp_path: Path) -> str:
    """Make an EX1-era database with one course, lecture and manual task."""
    url = f"sqlite:///{tmp_path / 'ex1_0008.db'}"
    with engine_for(url) as engine:
        early = [SQLModel.metadata.tables[name] for name in EX1_TABLES]
        SQLModel.metadata.create_all(engine, tables=early)
        with engine.begin() as conn:
            conn.execute(text(COURSE_ROW))
            conn.execute(text(LECTURE_ROW))
            conn.execute(text(MANUAL_TASK_ROW))
    return url


def _rows(engine: Engine, query: str) -> list[tuple]:
    """Run a query and return its rows as tuples."""
    with engine.connect() as conn:
        return [tuple(row) for row in conn.execute(text(query))]


def test_0008_from_ex1_preserves_tasks_sets_null_on_lecture_delete_and_downgrades(
    tmp_path: Path,
) -> None:
    """EX1 reaches 0008, sets lecture_id NULL on lecture delete, and downgrades cleanly."""
    with engine_for(_ex1_database(tmp_path)) as engine:
        migrate_to(engine, "0007")
        upgrade_database(engine)
        assert current_revision(engine) == head_revision()
        inspector = inspect(engine)
        assert {c["name"] for c in inspector.get_columns("task")} >= NEW_COLUMNS
        assert "ix_task_lecture_id" in {i["name"] for i in inspector.get_indexes("task")}
        assert _rows(engine, "SELECT id, title, lecture_id FROM task") == [(1, "EX1", None)]

        with engine.begin() as conn:
            conn.execute(text(LECTURE_TASK_ROW))
            conn.execute(text("DELETE FROM lecture WHERE id = 1"))
        assert _rows(engine, "SELECT id, lecture_id, quote FROM task WHERE id = 2") == [
            (2, None, "הגשה")
        ]

        migrate_to(engine, "0007", down=True)
        assert not (NEW_COLUMNS & {c["name"] for c in inspect(engine).get_columns("task")})
        assert _rows(engine, "SELECT id, title FROM task ORDER BY id") == [(1, "EX1"), (2, "HW2")]

        upgrade_database(engine)
        assert current_revision(engine) == head_revision()


def test_0008_is_a_no_op_on_tables_create_all_already_made(db_url: str) -> None:
    """A database made by ``create_all`` keeps its task columns and reaches head cleanly."""
    with engine_for(db_url) as engine:
        SQLModel.metadata.create_all(engine)
        upgrade_database(engine)
        assert current_revision(engine) == head_revision()
        assert {c["name"] for c in inspect(engine).get_columns("task")} >= NEW_COLUMNS
