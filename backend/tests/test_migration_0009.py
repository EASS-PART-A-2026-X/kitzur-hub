"""Migration 0009: old-shape summaries are dropped, a glossary column is added, the rest stays."""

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
OLD_SUMMARY_ROW = (
    "INSERT INTO lecture_summary (id, lecture_id, overview, sections, updated_at) VALUES"
    ' (1, 1, \'old\', \'[{"title": "t", "bullets": ["b"], "segment_index": 0,'
    ' "quote": "q", "start_sec": 0.0}]\', \'2026-12-16 10:00:00\')'
)
RADAR_ROW = (
    "INSERT INTO radar_hit (id, course_id, lecture_id, segment_index, start_sec, quote, topic,"
    " reason, signal_kind, created_at) VALUES (1, 1, 1, 0, 0.0, 'q', 'DP', 'r', 'emphasis',"
    " '2026-12-16 10:00:00')"
)


def _fill_at_0008(engine: Engine) -> None:
    """Migrate an EX1-era database to 0008 and add one old-shape summary and one radar hit."""
    early = [SQLModel.metadata.tables[name] for name in EX1_TABLES]
    SQLModel.metadata.create_all(engine, tables=early)
    migrate_to(engine, "0008")
    with engine.begin() as conn:
        for row in (COURSE_ROW, LECTURE_ROW, OLD_SUMMARY_ROW, RADAR_ROW):
            conn.execute(text(row))


def _count(engine: Engine, table: str) -> int:
    """Count the rows of one table."""
    with engine.connect() as conn:
        return conn.execute(text(f"SELECT COUNT(*) FROM {table}")).scalar_one()


def test_0009_drops_old_summaries_keeps_radar_and_cards(tmp_path: Path) -> None:
    """Old summaries are deleted, radar rows stay, the glossary column appears and goes back."""
    with engine_for(f"sqlite:///{tmp_path / 'at_0008.db'}") as engine:
        _fill_at_0008(engine)
        upgrade_database(engine)
        assert current_revision(engine) == head_revision()
        assert _count(engine, "lecture_summary") == 0
        assert _count(engine, "radar_hit") == 1
        columns = {c["name"] for c in inspect(engine).get_columns("lecture_summary")}
        assert "glossary" in columns

        migrate_to(engine, "0008", down=True)
        columns = {c["name"] for c in inspect(engine).get_columns("lecture_summary")}
        assert "glossary" not in columns


def test_0009_keeps_new_summaries_when_the_glossary_column_exists(tmp_path: Path) -> None:
    """A table that already has the glossary column holds new-shape summaries; none is deleted."""
    with engine_for(f"sqlite:///{tmp_path / 'has_glossary.db'}") as engine:
        _fill_at_0008(engine)
        with engine.begin() as conn:
            conn.execute(text("ALTER TABLE lecture_summary ADD COLUMN glossary JSON DEFAULT '[]'"))
        upgrade_database(engine)
        assert current_revision(engine) == head_revision()
        assert _count(engine, "lecture_summary") == 1
