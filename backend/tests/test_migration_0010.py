"""Migration 0010: pre-study summaries are dropped, four study columns are added, the rest stays."""

from pathlib import Path

from sqlalchemy import Engine, inspect, text
from sqlmodel import SQLModel

from app.migrate import upgrade_database
from tests.test_migration_0008 import LECTURE_TASK_ROW
from tests.test_migration_0009 import COURSE_ROW, LECTURE_ROW, RADAR_ROW
from tests.test_migrations import (
    EX1_TABLES,
    current_revision,
    engine_for,
    head_revision,
    migrate_to,
)

SUMMARY_ROW = (
    "INSERT INTO lecture_summary (id, lecture_id, overview, sections, glossary, updated_at)"
    " VALUES (1, 1, 'old', '[]', '[]', '2026-12-18 10:00:00')"
)
QUESTION_ROW = "INSERT INTO question (id, course_id, lecture_id, prompt) VALUES (1, 1, 1, 'Q')"
STUDY_COLUMNS = {"admin", "class_qa", "lecturer_notes", "self_check"}
KEPT_TABLES = ("radar_hit", "question", "task")


def _fill_at_0009(engine: Engine) -> None:
    """Migrate an EX1-era database to 0009 and add a summary, a radar hit, a card and a task."""
    early = [SQLModel.metadata.tables[name] for name in EX1_TABLES]
    SQLModel.metadata.create_all(engine, tables=early)
    migrate_to(engine, "0009")
    with engine.begin() as conn:
        for row in (
            COURSE_ROW,
            LECTURE_ROW,
            SUMMARY_ROW,
            RADAR_ROW,
            QUESTION_ROW,
            LECTURE_TASK_ROW,
        ):
            conn.execute(text(row))


def _count(engine: Engine, table: str) -> int:
    """Count the rows of one table."""
    with engine.connect() as conn:
        return conn.execute(text(f"SELECT COUNT(*) FROM {table}")).scalar_one()


def _summary_columns(engine: Engine) -> set[str]:
    """Return the column names ``lecture_summary`` has now."""
    return {c["name"] for c in inspect(engine).get_columns("lecture_summary")}


def test_0010_drops_summaries_keeps_radar_cards_and_tasks(tmp_path: Path) -> None:
    """Summaries are deleted, other analysis rows stay, the study columns appear and go back."""
    with engine_for(f"sqlite:///{tmp_path / 'at_0009.db'}") as engine:
        _fill_at_0009(engine)
        upgrade_database(engine)
        assert current_revision(engine) == head_revision()
        assert _count(engine, "lecture_summary") == 0
        assert [_count(engine, table) for table in KEPT_TABLES] == [1, 1, 1]
        assert _summary_columns(engine) >= STUDY_COLUMNS

        migrate_to(engine, "0009", down=True)
        assert not STUDY_COLUMNS & _summary_columns(engine)


def test_0010_keeps_summaries_when_the_study_columns_exist(tmp_path: Path) -> None:
    """A table that already has every study column holds study summaries; none is deleted."""
    with engine_for(f"sqlite:///{tmp_path / 'has_study.db'}") as engine:
        _fill_at_0009(engine)
        with engine.begin() as conn:
            for name in sorted(STUDY_COLUMNS):
                conn.execute(
                    text(f"ALTER TABLE lecture_summary ADD COLUMN {name} JSON DEFAULT '[]'")
                )
        upgrade_database(engine)
        assert current_revision(engine) == head_revision()
        assert _count(engine, "lecture_summary") == 1
