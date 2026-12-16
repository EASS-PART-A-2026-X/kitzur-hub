"""Migration 0007: lecture analysis tables and ``question.source``, from an EX1-era database."""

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
QUESTION_ROW = "INSERT INTO question (id, course_id, lecture_id, prompt) VALUES (1, 1, 1, 'Q')"
ATTEMPT_ROW = (
    "INSERT INTO attempt (id, question_id, correct, answered_at)"
    " VALUES (1, 1, 1, '2026-12-01 10:00:00')"
)
SECOND_LECTURE_ROW = LECTURE_ROW.replace("(1, 1, 'L1'", "(2, 1, 'L2'").replace("'abc'", "'def'")
RADAR_ROW = (
    "INSERT INTO radar_hit (course_id, lecture_id, segment_index, start_sec, quote, topic, reason,"
    " signal_kind, created_at) VALUES (1, 2, 0, 0.0, 'q', 't', 'r', 'emphasis',"
    " '2026-12-01 10:00:00')"
)
NEW_TABLES = {"lecture_summary", "radar_hit"}


def _ex1_database(tmp_path: Path) -> str:
    """Make a database with only the EX1 tables and one course and lecture, return its URL."""
    url = f"sqlite:///{tmp_path / 'ex1.db'}"
    with engine_for(url) as engine:
        early = [SQLModel.metadata.tables[name] for name in EX1_TABLES]
        SQLModel.metadata.create_all(engine, tables=early)
        with engine.begin() as conn:
            conn.execute(text(COURSE_ROW))
            conn.execute(text(LECTURE_ROW))
    return url


def _rows(engine: Engine, query: str) -> list[tuple]:
    """Run a query and return its rows as tuples."""
    with engine.connect() as conn:
        return [tuple(row) for row in conn.execute(text(query))]


def test_0007_from_an_ex1_database_backfills_manual_and_downgrades_cleanly(tmp_path: Path) -> None:
    """An EX1 database reaches 0007 with old questions as ``manual``; downgrade keeps data."""
    with engine_for(_ex1_database(tmp_path)) as engine:
        migrate_to(engine, "0006")
        assert not NEW_TABLES & set(inspect(engine).get_table_names())
        with engine.begin() as conn:
            conn.execute(text(QUESTION_ROW))
            conn.execute(text(ATTEMPT_ROW))

        migrate_to(engine, "0007")
        inspector = inspect(engine)
        assert set(inspector.get_table_names()) >= NEW_TABLES
        assert {i["name"] for i in inspector.get_indexes("radar_hit")} == {
            "ix_radar_hit_course_id",
            "ix_radar_hit_lecture_id",
        }
        [summary_index] = inspector.get_indexes("lecture_summary")
        assert summary_index["unique"] and summary_index["column_names"] == ["lecture_id"]
        assert _rows(engine, "SELECT id, source FROM question") == [(1, "manual")]
        with engine.begin() as conn:
            conn.execute(text(SECOND_LECTURE_ROW))
            conn.execute(text(RADAR_ROW))
            conn.execute(text("DELETE FROM lecture WHERE id = 2"))
        assert _rows(engine, "SELECT id FROM radar_hit") == []

        migrate_to(engine, "0006", down=True)
        assert not NEW_TABLES & set(inspect(engine).get_table_names())
        columns = {c["name"] for c in inspect(engine).get_columns("question")}
        assert "source" not in columns
        assert _rows(engine, "SELECT id FROM attempt") == [(1,)]

        upgrade_database(engine)
        assert current_revision(engine) == head_revision()
        assert _rows(engine, "SELECT source FROM question") == [("manual",)]


def test_0007_is_a_no_op_on_tables_create_all_already_made(db_url: str) -> None:
    """A database made by ``create_all`` keeps its tables and column and reaches the head."""
    with engine_for(db_url) as engine:
        SQLModel.metadata.create_all(engine)
        migrate_to(engine, "0007")
        assert current_revision(engine) == head_revision()
        assert set(inspect(engine).get_table_names()) >= NEW_TABLES
