"""Migration 0011: the usage table starts with the stored jobs, and their quota stays spent."""

from pathlib import Path

from sqlalchemy import inspect, text
from sqlmodel import Session, select

from app.migrate import upgrade_database
from app.models.job import JobKind, JobUsage
from tests.migration_helpers import (
    current_revision,
    ex1_engine,
    head_revision,
    migrate_to,
)

JOB_ROW = (
    "INSERT INTO job (id, kind, status, course_id, attempt, available_at, input, created_at)"
    " VALUES (1, 'ask_lecture', 'DONE', 1, 1, '2026-12-24 10:00:00', '{}', '2026-12-24 10:00:00')"
)


def test_0011_counts_stored_jobs_after_their_course_is_deleted(tmp_path: Path) -> None:
    """An EX1 database upgraded with a job keeps that job counted once its course is gone."""
    with ex1_engine(tmp_path) as engine:
        migrate_to(engine, "0010")
        with engine.begin() as conn:
            conn.execute(text(JOB_ROW))

        upgrade_database(engine)
        assert current_revision(engine) == head_revision()
        with engine.begin() as conn:
            conn.execute(text("DELETE FROM course"))
            assert conn.execute(text("SELECT COUNT(*) FROM job")).scalar_one() == 0
        with Session(engine) as session:
            usage = session.exec(select(JobUsage)).one()
            assert usage.kind == JobKind.ASK_LECTURE
            assert usage.created_at.isoformat() == "2026-12-24T10:00:00+00:00"

        migrate_to(engine, "0010", down=True)
        assert "job_usage" not in inspect(engine).get_table_names()
