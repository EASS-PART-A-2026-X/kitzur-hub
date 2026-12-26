"""Migration 0006: create and drop the ``lecturechunk`` table cleanly."""

from pathlib import Path

from sqlalchemy import inspect, text

from app.migrate import upgrade_database
from app.search.chunk import pack_vector
from tests.migration_helpers import (
    assert_ex1_rows_kept,
    current_revision,
    ex1_engine,
    head_revision,
    migrate_to,
)

EXPECTED_COLUMNS = {
    "id",
    "course_id",
    "lecture_id",
    "chunk_index",
    "start_seg_index",
    "end_seg_index",
    "text",
    "embedding",
    "embedding_model",
}
EXPECTED_INDEXES = {
    "ix_lecturechunk_course_id",
    "ix_lecturechunk_lecture_id",
    "ix_lecturechunk_scope",
}
CHUNK_ROW = (
    "INSERT INTO lecturechunk (course_id, lecture_id, chunk_index, start_seg_index, end_seg_index,"
    " text, embedding, embedding_model)"
    " VALUES (1, 1, 0, 0, 1, 'knapsack chunk', :vec, 'baai/bge-m3')"
)


def test_0006_upgrade_and_downgrade_are_clean(tmp_path: Path) -> None:
    """0006 adds ``lecturechunk`` with its indexes, and downgrade drops it without losing data."""
    with ex1_engine(tmp_path) as engine:
        migrate_to(engine, "0005")
        assert "lecturechunk" not in inspect(engine).get_table_names()

        migrate_to(engine, "0006")
        inspector = inspect(engine)
        assert "lecturechunk" in inspector.get_table_names()
        columns = {col["name"] for col in inspector.get_columns("lecturechunk")}
        assert columns == EXPECTED_COLUMNS
        indexes = {idx["name"] for idx in inspector.get_indexes("lecturechunk")}
        assert indexes >= EXPECTED_INDEXES

        packed = pack_vector([0.25, -0.5, 0.75])
        with engine.begin() as conn:
            conn.execute(text(CHUNK_ROW), {"vec": packed})
            row = conn.execute(
                text("SELECT text, embedding, embedding_model FROM lecturechunk")
            ).one()
            assert row == ("knapsack chunk", packed, "baai/bge-m3")

        migrate_to(engine, "0005", down=True)
        assert "lecturechunk" not in inspect(engine).get_table_names()
        assert_ex1_rows_kept(engine)

        upgrade_database(engine)
        assert current_revision(engine) == head_revision()
        assert "lecturechunk" in inspect(engine).get_table_names()
