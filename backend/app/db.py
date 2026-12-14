"""Database engine and per-request session."""

from collections.abc import Iterator
from pathlib import Path

from sqlalchemy import Engine, event
from sqlmodel import Session, create_engine

from app.settings import SQLITE_DIALECT, SQLITE_FILE_PREFIX, SQLITE_MEMORY
from app.state import EngineDep

# How long a writer waits for the SQLite lock before failing; covers a worker commit burst.
BUSY_TIMEOUT_MS = 5000


def make_engine(url: str) -> Engine:
    """Create an engine, preparing SQLite-specific settings.

    Developer note: workers, sweeps and HTTP requests write concurrently. Setting
    ``PRAGMA busy_timeout`` before ``PRAGMA journal_mode=WAL`` prevents
    connect races, ``PRAGMA foreign_keys=ON`` keeps cascade deletes enforced, and
    ``PRAGMA synchronous=NORMAL`` trades unneeded fsyncs in WAL mode for speed.
    ``check_same_thread=False`` lets FastAPI sync endpoints and worker threads
    share the engine while each keeps its own session.

    Args:
        url: SQLAlchemy database URL.

    Returns:
        A configured engine.
    """
    if not url.startswith(SQLITE_DIALECT):
        return create_engine(url)

    path = url.removeprefix(SQLITE_FILE_PREFIX)
    is_file = bool(path and path != url and not path.startswith(SQLITE_MEMORY))
    if is_file:
        Path(path).parent.mkdir(parents=True, exist_ok=True)

    engine = create_engine(url, connect_args={"check_same_thread": False})

    @event.listens_for(engine, "connect")
    def configure_sqlite(dbapi_connection, _record) -> None:
        """Apply per-connection SQLite pragmas in safe order."""
        dbapi_connection.execute(f"PRAGMA busy_timeout={BUSY_TIMEOUT_MS}")
        dbapi_connection.execute("PRAGMA foreign_keys=ON")
        dbapi_connection.execute("PRAGMA synchronous=NORMAL")

    if is_file:
        with engine.connect() as conn:
            conn.exec_driver_sql("PRAGMA journal_mode=WAL")

    return engine


def get_session(engine: EngineDep) -> Iterator[Session]:
    """FastAPI dependency: one session per request, closed afterwards.

    Args:
        engine: The app's database engine (each app instance owns its own database).

    Yields:
        An open session bound to the app's engine.
    """
    with Session(engine) as session:
        yield session
