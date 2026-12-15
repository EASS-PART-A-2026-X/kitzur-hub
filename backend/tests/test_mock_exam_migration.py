"""Migration 0005: mock exam tables and the widened job kind, with job history kept."""

from sqlalchemy import inspect, text

from app.migrate import upgrade_database
from tests.test_migrations import (
    EVENT_ROW,
    JOB_ROW,
    current_revision,
    engine_for,
    head_revision,
    migrate_to,
)

MOCK_EXAM_TABLES = {"mockexam", "mockexamquestion", "mockexamattempt"}


def test_0005_upgrade_keeps_jobs_and_downgrade_is_clean(db_url: str) -> None:
    """0005 adds the tables and the job kind without losing events; downgrade undoes both."""
    with engine_for(db_url) as engine:
        migrate_to(engine, "0004")
        with engine.begin() as conn:
            conn.execute(
                text("INSERT INTO course (id, name, code, semester) VALUES (1, 'A', 'A', 'S')")
            )
            conn.execute(text(JOB_ROW), {"id": 1, "kind": "EXTRACT_TEMPLATE"})
            conn.execute(text(EVENT_ROW), {"job_id": 1})

        migrate_to(engine, "0005")
        assert set(inspect(engine).get_table_names()) >= MOCK_EXAM_TABLES
        with engine.begin() as conn:
            assert conn.execute(text("SELECT job_id FROM jobevent")).scalars().all() == [1]
            conn.execute(text(JOB_ROW), {"id": 2, "kind": "GENERATE_MOCK_EXAM"})
            conn.execute(text(EVENT_ROW), {"job_id": 2})

        migrate_to(engine, "0004", down=True)
        assert not MOCK_EXAM_TABLES & set(inspect(engine).get_table_names())
        with engine.connect() as conn:
            assert conn.execute(text("SELECT id FROM job")).scalars().all() == [1]
            assert conn.execute(text("SELECT job_id FROM jobevent")).scalars().all() == [1]

        upgrade_database(engine)
        assert current_revision(engine) == head_revision()
