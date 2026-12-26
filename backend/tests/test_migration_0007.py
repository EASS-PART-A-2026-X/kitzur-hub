"""Migration 0007: lecture analysis tables and ``question.source``, from an EX1 database."""

from pathlib import Path

from sqlalchemy import inspect

from app.migrate import upgrade_database
from tests.migration_helpers import (
    QUESTION_ROW,
    RADAR_ROW,
    add_rows,
    assert_ex1_rows_kept,
    columns_of,
    current_revision,
    ex1_engine,
    head_revision,
    migrate_to,
    record_revision,
    rows_of,
)

ATTEMPT_ROW = (
    "INSERT INTO attempt (id, question_id, correct, answered_at)"
    " VALUES (1, 1, 1, '2026-12-01 10:00:00')"
)
SECOND_LECTURE_ROW = (
    "INSERT INTO lecture (id, course_id, title, source_format, segments, duration_sec, sha256,"
    " created_at) VALUES (2, 1, 'L2', 'TEXT', '[]', 60.0, 'def', '2026-12-01 10:00:00')"
)
SECOND_LECTURE_RADAR_ROW = RADAR_ROW.replace("VALUES (1, 1, 1,", "VALUES (2, 1, 2,")
AI_CARD_ROW = (
    "INSERT INTO question (id, course_id, lecture_id, prompt, source)"
    " VALUES (1, 1, 1, 'Q', 'lecture_pipeline')"
)
NEW_TABLES = {"lecture_summary", "radar_hit"}


def test_0007_from_an_ex1_database_backfills_manual_and_downgrades_cleanly(tmp_path: Path) -> None:
    """An EX1 database reaches 0007 with old questions as ``manual``; downgrade keeps data."""
    with ex1_engine(tmp_path) as engine:
        migrate_to(engine, "0006")
        assert not NEW_TABLES & set(inspect(engine).get_table_names())
        add_rows(engine, QUESTION_ROW, ATTEMPT_ROW)

        migrate_to(engine, "0007")
        inspector = inspect(engine)
        assert set(inspector.get_table_names()) >= NEW_TABLES
        assert {i["name"] for i in inspector.get_indexes("radar_hit")} == {
            "ix_radar_hit_course_id",
            "ix_radar_hit_lecture_id",
        }
        [summary_index] = inspector.get_indexes("lecture_summary")
        assert summary_index["unique"] and summary_index["column_names"] == ["lecture_id"]
        assert rows_of(engine, "SELECT id, source FROM question") == [(1, "manual")]
        add_rows(engine, SECOND_LECTURE_ROW, RADAR_ROW, SECOND_LECTURE_RADAR_ROW)
        add_rows(engine, "DELETE FROM lecture WHERE id = 2")
        assert rows_of(engine, "SELECT id FROM radar_hit") == [(1,)]

        migrate_to(engine, "0006", down=True)
        assert not NEW_TABLES & set(inspect(engine).get_table_names())
        assert "source" not in columns_of(engine, "question")
        assert rows_of(engine, "SELECT id FROM attempt") == [(1,)]

        upgrade_database(engine)
        assert current_revision(engine) == head_revision()
        assert rows_of(engine, "SELECT source FROM question") == [("manual",)]
        assert_ex1_rows_kept(engine)


def test_0007_is_a_no_op_on_tables_create_all_already_made(tmp_path: Path) -> None:
    """A database that has the 0007 tables while recorded at 0006 keeps every row."""
    with ex1_engine(tmp_path) as engine:
        migrate_to(engine, "0007")
        add_rows(engine, AI_CARD_ROW, RADAR_ROW)
        record_revision(engine, "0006")

        migrate_to(engine, "0007")
        assert current_revision(engine) == "0007"
        assert rows_of(engine, "SELECT id, source FROM question") == [(1, "lecture_pipeline")]
        assert rows_of(engine, "SELECT id FROM radar_hit") == [(1,)]
        assert_ex1_rows_kept(engine)
