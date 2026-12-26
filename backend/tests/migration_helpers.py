"""Helpers shared by the migration tests: old databases, moves between revisions, shared rows."""

import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

from alembic import command
from alembic.migration import MigrationContext
from alembic.script import ScriptDirectory
from sqlalchemy import Engine, inspect, text

from app.db import make_engine
from app.migrate import alembic_config

FIXTURES = Path(__file__).parent / "fixtures"
# Dumps of databases written by old code. Building them from today's models would give the old
# tables today's columns, and the migration under test would have nothing left to do.
EX1_DUMP = "ex1.sql"
PRE_R1_DUMP = "pre_r1.sql"
# What must be left of the EX1 dump's rows after any migration, one query per table.
EX1_ROWS = {
    "SELECT id, name, code, semester FROM course": [(1, "Alg", "ALG-1", "2027A")],
    "SELECT id, course_id, title, duration_sec, sha256 FROM lecture": [(1, 1, "L1", 60.0, "abc")],
    "SELECT id, title, kind, due_at, weight_pct, status, origin FROM task WHERE id = 1": [
        (1, "EX1", "HOMEWORK", "2026-12-10 23:59:00.000000", 20, "DOING", "MANUAL")
    ],
}
JOB_ROW = (
    "INSERT INTO job (id, kind, status, attempt, available_at, input, created_at, course_id)"
    " VALUES (:id, :kind, 'DONE', 1, '2026-12-01 10:00:00', '{}', '2026-12-01 10:00:00', 1)"
)
EVENT_ROW = (
    "INSERT INTO jobevent (job_id, seq, type, data, at)"
    " VALUES (:job_id, 1, 'queued', '{\"position\": 1}', '2026-12-01 10:00:00')"
)
QUESTION_ROW = "INSERT INTO question (id, course_id, lecture_id, prompt) VALUES (1, 1, 1, 'Q')"
RADAR_ROW = (
    "INSERT INTO radar_hit (id, course_id, lecture_id, segment_index, start_sec, quote, topic,"
    " reason, signal_kind, created_at) VALUES (1, 1, 1, 0, 0.0, 'q', 'DP', 'r', 'emphasis',"
    " '2026-12-16 10:00:00')"
)
LECTURE_TASK_ROW = (
    "INSERT INTO task (id, course_id, title, kind, status, origin, lecture_id, segment_index,"
    " start_sec, quote) VALUES (2, 1, 'HW2', 'HOMEWORK', 'TODO', 'LECTURE', 1, 3, 120.0, 'הגשה')"
)


def load_dump(path: Path, dump: str, edit: tuple[str, str] | None = None) -> str:
    """Write an old database dump into a new SQLite file.

    Args:
        path: File to create.
        dump: Name of the dump in ``fixtures/``.
        edit: Optional (old, new) text replacement applied to the dump first.

    Returns:
        The database URL.
    """
    script = (FIXTURES / dump).read_text(encoding="utf-8")
    if edit is not None:
        script = script.replace(*edit, 1)
    with sqlite3.connect(path) as con:
        con.executescript(script)
    con.close()
    return f"sqlite:///{path}"


@contextmanager
def engine_for(url: str) -> Iterator[Engine]:
    """Open an engine and dispose of it afterwards, so no SQLite connection is left open."""
    engine = make_engine(url)
    try:
        yield engine
    finally:
        engine.dispose()


@contextmanager
def ex1_engine(tmp_path: Path) -> Iterator[Engine]:
    """Open an engine on a new copy of the EX1 database."""
    with engine_for(load_dump(tmp_path / "ex1.db", EX1_DUMP)) as engine:
        yield engine


def head_revision() -> str:
    """Return the newest migration revision."""
    head = ScriptDirectory.from_config(alembic_config()).get_current_head()
    assert head is not None
    return head


def current_revision(engine: Engine) -> str | None:
    """Return the revision recorded in a database."""
    with engine.connect() as conn:
        return MigrationContext.configure(conn).get_current_revision()


def migrate_to(engine: Engine, revision: str, *, down: bool = False) -> None:
    """Upgrade or downgrade a database to one revision."""
    config = alembic_config()
    with engine.begin() as connection:
        config.attributes["connection"] = connection
        (command.downgrade if down else command.upgrade)(config, revision)


def record_revision(engine: Engine, revision: str) -> None:
    """Record an older revision without a downgrade, as if ``create_all`` made the newer tables."""
    with engine.begin() as conn:
        conn.execute(text("UPDATE alembic_version SET version_num = :new"), {"new": revision})


def columns_of(engine: Engine, table: str) -> set[str]:
    """Return the column names a table has now."""
    return {column["name"] for column in inspect(engine).get_columns(table)}


def rows_of(engine: Engine, query: str) -> list[tuple]:
    """Run a query and return its rows as tuples."""
    with engine.connect() as conn:
        return [tuple(row) for row in conn.execute(text(query))]


def count_of(engine: Engine, table: str) -> int:
    """Count the rows of one table."""
    return rows_of(engine, f"SELECT COUNT(*) FROM {table}")[0][0]


def add_rows(engine: Engine, *statements: str) -> None:
    """Run INSERT statements (or any other SQL) in one transaction."""
    with engine.begin() as conn:
        for statement in statements:
            conn.execute(text(statement))


def assert_ex1_rows_kept(engine: Engine) -> None:
    """Check that the course, lecture and task of the EX1 dump are unchanged."""
    assert {query: rows_of(engine, query) for query in EX1_ROWS} == EX1_ROWS
