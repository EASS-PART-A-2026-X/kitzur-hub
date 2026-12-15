"""Migration 0006: create and drop the ``lecturechunk`` table cleanly."""

from sqlalchemy import inspect, text

from app.migrate import upgrade_database
from app.search.chunk import pack_vector
from tests.test_migrations import current_revision, engine_for, head_revision, migrate_to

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
COURSE_ROW = "INSERT INTO course (id, name, code, semester) VALUES (1, 'Alg', 'ALG-1', '2027A')"
LECTURE_ROW = (
    "INSERT INTO lecture (id, course_id, title, source_format, segments, duration_sec, sha256,"
    " created_at) VALUES (1, 1, 'L1', 'txt', '[]', 60.0, 'abc', '2026-12-01 10:00:00')"
)
CHUNK_ROW = (
    "INSERT INTO lecturechunk (course_id, lecture_id, chunk_index, start_seg_index, end_seg_index,"
    " text, embedding, embedding_model)"
    " VALUES (1, 1, 0, 0, 1, 'knapsack chunk', :vec, 'baai/bge-m3')"
)


def test_0006_upgrade_and_downgrade_are_clean(db_url: str) -> None:
    """0006 adds ``lecturechunk`` with its indexes, and downgrade drops it without losing data."""
    with engine_for(db_url) as engine:
        migrate_to(engine, "0005")
        assert "lecturechunk" not in inspect(engine).get_table_names()
        with engine.begin() as conn:
            conn.execute(text(COURSE_ROW))
            conn.execute(text(LECTURE_ROW))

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
        with engine.connect() as conn:
            assert conn.execute(text("SELECT id FROM course")).scalars().all() == [1]
            assert conn.execute(text("SELECT id FROM lecture")).scalars().all() == [1]

        upgrade_database(engine)
        assert current_revision(engine) == head_revision()
        assert "lecturechunk" in inspect(engine).get_table_names()
