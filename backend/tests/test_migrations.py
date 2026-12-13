"""Alembic migrations: new databases, existing pre-Alembic databases, and model drift."""

import importlib.util
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from alembic.script import ScriptDirectory
from fastapi.testclient import TestClient
from sqlalchemy import Engine, inspect, text
from sqlmodel import SQLModel

from app.db import make_engine
from app.main import create_app
from app.migrate import alembic_config, upgrade_database
from tests.conftest import COURSE

BASELINE_FILE = Path(__file__).resolve().parents[1] / "migrations" / "versions" / "0001_baseline.py"
# Virtual table and its shadow tables are created by raw DDL, not by SQLModel metadata.
FTS_TABLES = ("segment_fts",)
# The only tables an EX1 database has: later stages added the rest with create_all.
EX1_TABLES = ("course", "lecture", "task")


def baseline_fts_ddl() -> str:
    """Return the search index DDL frozen in the baseline migration (the pre-Alembic schema)."""
    spec = importlib.util.spec_from_file_location("baseline", BASELINE_FILE)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.FTS_DDL


def head_revision() -> str:
    """Return the newest migration revision."""
    head = ScriptDirectory.from_config(alembic_config()).get_current_head()
    assert head is not None
    return head


@contextmanager
def engine_for(url: str) -> Iterator[Engine]:
    """Open an engine and dispose of it afterwards, so no SQLite connection is left open."""
    engine = make_engine(url)
    try:
        yield engine
    finally:
        engine.dispose()


def current_revision(engine: Engine) -> str | None:
    """Return the revision recorded in a database."""
    with engine.connect() as conn:
        return MigrationContext.configure(conn).get_current_revision()


def test_new_database_upgrades_to_head(db_url: str) -> None:
    """An empty file gets every table, the search index and the head revision."""
    with engine_for(db_url) as engine:
        upgrade_database(engine)

        assert current_revision(engine) == head_revision()
        assert "segment_fts" in inspect(engine).get_table_names()


def test_existing_database_is_adopted_then_upgraded(tmp_path: Path) -> None:
    """A database made before Alembic keeps its rows and ends at the head revision."""
    with engine_for(f"sqlite:///{tmp_path / 'old.db'}") as engine:
        SQLModel.metadata.create_all(engine)
        with engine.begin() as conn:
            conn.exec_driver_sql(baseline_fts_ddl())
            conn.execute(
                text("INSERT INTO course (name, code, semester) VALUES ('EASS', 'EASS-X', '2027A')")
            )

        upgrade_database(engine)

        assert current_revision(engine) == head_revision()
        with engine.connect() as conn:
            assert conn.execute(text("SELECT name FROM course")).scalar_one() == "EASS"


def test_database_older_than_later_tables_gets_them(tmp_path: Path) -> None:
    """An EX1-era database (courses, lectures and tasks only) gains the tables added later."""
    early = [SQLModel.metadata.tables[name] for name in EX1_TABLES]
    with engine_for(f"sqlite:///{tmp_path / 'ex1.db'}") as engine:
        SQLModel.metadata.create_all(engine, tables=early)
        with engine.begin() as conn:
            conn.execute(
                text("INSERT INTO course (name, code, semester) VALUES ('EASS', 'EASS-X', '2027A')")
            )

        upgrade_database(engine)

        assert current_revision(engine) == head_revision()
        tables = set(inspect(engine).get_table_names())
        assert {"job", "jobevent", "question", "attempt", "material", "segment_fts"} <= tables
        with engine.connect() as conn:
            assert conn.execute(text("SELECT name FROM course")).scalar_one() == "EASS"


def test_models_match_migrations(db_url: str) -> None:
    """Upgrading to head builds exactly the schema the models describe."""
    with engine_for(db_url) as engine, engine.connect() as conn:
        upgrade_database(engine)
        diffs = compare_metadata(MigrationContext.configure(conn), SQLModel.metadata)
    assert [d for d in diffs if not any(t in str(d) for t in FTS_TABLES)] == []


def test_two_apps_on_one_file_start_cleanly(db_url: str) -> None:
    """A restart on the same file runs no migration twice and keeps the data."""
    with TestClient(create_app(db_url, seed_demo=False, start_workers=False)) as first:
        first.post("/courses", json=COURSE)
    with TestClient(create_app(db_url, seed_demo=False, start_workers=False)) as second:
        assert len(second.get("/courses").json()) == 1
