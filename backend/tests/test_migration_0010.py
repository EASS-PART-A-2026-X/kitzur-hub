"""Migration 0010: pre-study summaries are dropped, four study columns are added, the rest stays."""

from pathlib import Path

from sqlalchemy import Engine

from app.migrate import upgrade_database
from tests.migration_helpers import (
    LECTURE_TASK_ROW,
    QUESTION_ROW,
    RADAR_ROW,
    add_rows,
    assert_ex1_rows_kept,
    columns_of,
    count_of,
    current_revision,
    ex1_engine,
    head_revision,
    migrate_to,
)

SUMMARY_ROW = (
    "INSERT INTO lecture_summary (id, lecture_id, overview, sections, glossary, updated_at)"
    " VALUES (1, 1, 'old', '[]', '[]', '2026-12-18 10:00:00')"
)
STUDY_COLUMNS = {"admin", "class_qa", "lecturer_notes", "self_check"}
# Rows each table holds at 0009 and must still hold after it: one added here, plus the EX1 task.
KEPT_ROWS = {"radar_hit": 1, "question": 1, "task": 2}


def _fill_at_0009(engine: Engine) -> None:
    """Migrate an EX1 database to 0009 and add a summary, a radar hit, a card and a task."""
    migrate_to(engine, "0009")
    add_rows(engine, SUMMARY_ROW, RADAR_ROW, QUESTION_ROW, LECTURE_TASK_ROW)


def test_0010_drops_summaries_keeps_radar_cards_and_tasks(tmp_path: Path) -> None:
    """Summaries are deleted, other analysis rows stay, the study columns appear and go back."""
    with ex1_engine(tmp_path) as engine:
        _fill_at_0009(engine)
        upgrade_database(engine)
        assert current_revision(engine) == head_revision()
        assert count_of(engine, "lecture_summary") == 0
        assert {table: count_of(engine, table) for table in KEPT_ROWS} == KEPT_ROWS
        assert_ex1_rows_kept(engine)
        assert columns_of(engine, "lecture_summary") >= STUDY_COLUMNS

        migrate_to(engine, "0009", down=True)
        assert not STUDY_COLUMNS & columns_of(engine, "lecture_summary")


def test_0010_keeps_summaries_when_the_study_columns_exist(tmp_path: Path) -> None:
    """A table that already has every study column holds study summaries; none is deleted."""
    with ex1_engine(tmp_path) as engine:
        _fill_at_0009(engine)
        for name in sorted(STUDY_COLUMNS):
            add_rows(engine, f"ALTER TABLE lecture_summary ADD COLUMN {name} JSON DEFAULT '[]'")
        upgrade_database(engine)
        assert current_revision(engine) == head_revision()
        assert count_of(engine, "lecture_summary") == 1
