"""Migration 0009: old-shape summaries are dropped, a glossary column is added, the rest stays."""

from pathlib import Path

from sqlalchemy import Engine

from app.migrate import upgrade_database
from tests.migration_helpers import (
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

OLD_SUMMARY_ROW = (
    "INSERT INTO lecture_summary (id, lecture_id, overview, sections, updated_at) VALUES"
    ' (1, 1, \'old\', \'[{"title": "t", "bullets": ["b"], "segment_index": 0,'
    ' "quote": "q", "start_sec": 0.0}]\', \'2026-12-16 10:00:00\')'
)


def _fill_at_0008(engine: Engine) -> None:
    """Migrate an EX1 database to 0008 and add one old-shape summary and one radar hit."""
    migrate_to(engine, "0008")
    add_rows(engine, OLD_SUMMARY_ROW, RADAR_ROW)


def test_0009_drops_old_summaries_keeps_radar_and_cards(tmp_path: Path) -> None:
    """Old summaries are deleted, radar rows stay, the glossary column appears and goes back."""
    with ex1_engine(tmp_path) as engine:
        _fill_at_0008(engine)
        upgrade_database(engine)
        assert current_revision(engine) == head_revision()
        assert count_of(engine, "lecture_summary") == 0
        assert count_of(engine, "radar_hit") == 1
        assert "glossary" in columns_of(engine, "lecture_summary")
        assert_ex1_rows_kept(engine)

        migrate_to(engine, "0008", down=True)
        assert "glossary" not in columns_of(engine, "lecture_summary")
        assert count_of(engine, "radar_hit") == 1
        assert_ex1_rows_kept(engine)


def test_0009_keeps_new_summaries_when_the_glossary_column_exists(tmp_path: Path) -> None:
    """A table that already has the glossary column holds new-shape summaries; none is deleted."""
    with ex1_engine(tmp_path) as engine:
        _fill_at_0008(engine)
        add_rows(engine, "ALTER TABLE lecture_summary ADD COLUMN glossary JSON DEFAULT '[]'")
        migrate_to(engine, "0009")
        assert current_revision(engine) == "0009"
        assert count_of(engine, "lecture_summary") == 1
