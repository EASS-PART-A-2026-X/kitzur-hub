"""Alembic migrations: new databases, existing pre-Alembic databases, and model drift."""

from pathlib import Path

import pytest
from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from fastapi.testclient import TestClient
from sqlalchemy import inspect, text
from sqlmodel import SQLModel

from app import settings
from app.main import create_app
from app.migrate import alembic_config, upgrade_database
from tests.conftest import COURSE
from tests.migration_helpers import (
    EVENT_ROW,
    EX1_DUMP,
    JOB_ROW,
    PRE_R1_DUMP,
    add_rows,
    assert_ex1_rows_kept,
    columns_of,
    count_of,
    current_revision,
    engine_for,
    ex1_engine,
    head_revision,
    load_dump,
    migrate_to,
    rows_of,
)

# Virtual table and its shadow tables are created by raw DDL, not by SQLModel metadata.
FTS_TABLES = ("segment_fts",)
# A question revision 0002 cannot hold (it has a topic), so the downgrade to 0002 must refuse.
UNRESTORABLE_ROW = (
    "INSERT INTO question (course_id, prompt, topic, parts)"
    """ VALUES (1, 'Q', 'Graphs', '[{"answer_type": "choice"}]')"""
)


def test_new_database_upgrades_to_head(db_url: str) -> None:
    """An empty file gets every table, the search index and the head revision."""
    with engine_for(db_url) as engine:
        upgrade_database(engine)

        assert current_revision(engine) == head_revision()
        assert "segment_fts" in inspect(engine).get_table_names()


def test_existing_database_is_adopted_then_upgraded(tmp_path: Path) -> None:
    """A database made before Alembic keeps its rows and ends at the head revision."""
    with engine_for(load_dump(tmp_path / "old.db", PRE_R1_DUMP)) as engine:
        tables = ("course", "lecture", "job", "jobevent", "segment_fts")
        before = {table: count_of(engine, table) for table in tables}
        assert all(before.values())

        upgrade_database(engine)

        assert current_revision(engine) == head_revision()
        assert {table: count_of(engine, table) for table in tables} == before


def test_database_older_than_later_tables_gets_them(tmp_path: Path) -> None:
    """An EX1 database (courses, lectures and tasks only) gains the tables added later."""
    with ex1_engine(tmp_path) as engine:
        upgrade_database(engine)

        assert current_revision(engine) == head_revision()
        tables = set(inspect(engine).get_table_names())
        assert {"job", "jobevent", "question", "attempt", "material", "segment_fts"} <= tables
        assert_ex1_rows_kept(engine)


@pytest.mark.parametrize("dump", [None, EX1_DUMP, PRE_R1_DUMP])
def test_models_match_migrations(tmp_path: Path, dump: str | None) -> None:
    """Upgrading to head builds exactly the schema the models describe, from any old database."""
    path = tmp_path / "any.db"
    url = f"sqlite:///{path}" if dump is None else load_dump(path, dump)
    with engine_for(url) as engine:
        upgrade_database(engine)
        with engine.connect() as conn:
            diffs = compare_metadata(MigrationContext.configure(conn), SQLModel.metadata)
    assert [d for d in diffs if not any(t in str(d) for t in FTS_TABLES)] == []


def test_two_apps_on_one_file_start_cleanly(db_url: str) -> None:
    """A restart on the same file runs no migration twice and keeps the data."""
    with TestClient(create_app(db_url, seed_demo=False, start_workers=False)) as first:
        first.post("/courses", json=COURSE)
    with TestClient(create_app(db_url, seed_demo=False, start_workers=False)) as second:
        assert len(second.get("/courses").json()) == 1


def test_a_refused_command_line_downgrade_changes_nothing(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A migration that fails under the ``alembic`` command undoes its schema changes too."""
    with ex1_engine(tmp_path) as engine:
        migrate_to(engine, "0003")
        add_rows(engine, UNRESTORABLE_ROW)
        before = columns_of(engine, "question")
        monkeypatch.setenv("DATABASE_URL", str(engine.url))
        settings.get_settings.cache_clear()
        try:
            with pytest.raises(RuntimeError, match=r"question 1\b"):
                command.downgrade(alembic_config(), "0002")
        finally:
            settings.get_settings.cache_clear()

        assert current_revision(engine) == "0003"
        assert columns_of(engine, "question") == before


def test_0004_upgrade_keeps_jobs_and_downgrade_is_clean(tmp_path: Path) -> None:
    """0004 widens job kinds without losing job events, and its downgrade undoes every change."""
    exam_columns = {"exam_year", "exam_term", "image_count"}
    with ex1_engine(tmp_path) as engine:
        migrate_to(engine, "0003")
        with engine.begin() as conn:
            conn.execute(text(JOB_ROW), {"id": 1, "kind": "ASK_LECTURE"})
            conn.execute(text(EVENT_ROW), {"job_id": 1})

        migrate_to(engine, "0004")
        assert exam_columns <= columns_of(engine, "material")
        assert "examtemplate" in inspect(engine).get_table_names()
        assert count_of(engine, "jobevent") == 1
        with engine.begin() as conn:
            conn.execute(text(JOB_ROW), {"id": 2, "kind": "EXTRACT_TEMPLATE"})
            conn.execute(text(EVENT_ROW), {"job_id": 2})

        migrate_to(engine, "0003", down=True)
        assert not exam_columns & columns_of(engine, "material")
        assert "examtemplate" not in inspect(engine).get_table_names()
        assert rows_of(engine, "SELECT id FROM job") == [(1,)]
        assert rows_of(engine, "SELECT job_id FROM jobevent") == [(1,)]

        upgrade_database(engine)
        assert current_revision(engine) == head_revision()
        assert_ex1_rows_kept(engine)
