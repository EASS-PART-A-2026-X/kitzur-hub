"""Database engine and per-request session."""

import os
from collections.abc import Iterator
from pathlib import Path

from fastapi import Request
from sqlalchemy import Engine, event
from sqlmodel import Session, create_engine

DEFAULT_DATABASE_URL = "sqlite:///./data/app.db"


def database_url() -> str:
    """Read the database URL from the environment.

    Returns:
        ``DATABASE_URL`` if set, otherwise a SQLite file under ./data.
    """
    return os.environ.get("DATABASE_URL", DEFAULT_DATABASE_URL)


def make_engine(url: str) -> Engine:
    """Create an engine, preparing SQLite-specific settings.

    Developer note: workers, sweeps and HTTP requests write concurrently. Setting
    ``PRAGMA busy_timeout=5000`` before ``PRAGMA journal_mode=WAL`` prevents
    connect races, ``PRAGMA foreign_keys=ON`` keeps cascade deletes enforced, and
    ``PRAGMA synchronous=NORMAL`` trades unneeded fsyncs in WAL mode for speed.
    ``check_same_thread=False`` lets FastAPI sync endpoints and worker threads
    share the engine while each keeps its own session.

    Args:
        url: SQLAlchemy database URL.

    Returns:
        A configured engine.
    """
    if not url.startswith("sqlite"):
        return create_engine(url)

    path = url.removeprefix("sqlite:///")
    is_file = bool(path and path != url and not path.startswith(":memory:"))
    if is_file:
        Path(path).parent.mkdir(parents=True, exist_ok=True)

    engine = create_engine(url, connect_args={"check_same_thread": False})

    @event.listens_for(engine, "connect")
    def configure_sqlite(dbapi_connection, _record) -> None:
        """Apply per-connection SQLite pragmas in safe order."""
        dbapi_connection.execute("PRAGMA busy_timeout=5000")
        dbapi_connection.execute("PRAGMA foreign_keys=ON")
        dbapi_connection.execute("PRAGMA synchronous=NORMAL")

    if is_file:
        with engine.connect() as conn:
            conn.exec_driver_sql("PRAGMA journal_mode=WAL")

    return engine


def get_session(request: Request) -> Iterator[Session]:
    """FastAPI dependency: one session per request, closed afterwards.

    The engine lives on ``app.state`` so each app instance (and each test) owns
    its own database.

    Args:
        request: The current request.

    Yields:
        An open session bound to the app's engine.
    """
    with Session(request.app.state.engine) as session:
        yield session
