"""Database engine and per-request session."""

from collections.abc import Iterator
from pathlib import Path

from sqlalchemy import Connection, Engine, event
from sqlmodel import Session, create_engine

from app.settings import SQLITE_DIALECT, SQLITE_FILE_PREFIX, SQLITE_MEMORY
from app.state import EngineDep
from app.write_lock import begin_write

# How long a writer waits for the SQLite lock before failing; covers a worker commit burst.
BUSY_TIMEOUT_MS = 5000
# SQLAlchemy's "no limit": a checkout never waits. See ``make_engine`` for why a cap deadlocks.
UNLIMITED_OVERFLOW = -1
# Values of SQLite's ``user_version``, a number in the file header that is 0 unless set. A
# database is marked in the transaction that creates it, and the seed clears the mark.
SEED_NOT_PENDING = 0
SEED_PENDING = 1


def make_engine(url: str) -> Engine:
    """Create an engine, preparing SQLite-specific settings.

    Developer note: workers, sweeps and HTTP requests write concurrently. Setting
    ``PRAGMA busy_timeout`` before ``PRAGMA journal_mode=WAL`` prevents
    connect races, ``PRAGMA foreign_keys=ON`` keeps cascade deletes enforced, and
    ``PRAGMA synchronous=NORMAL`` trades unneeded fsyncs in WAL mode for speed.
    ``check_same_thread=False`` lets FastAPI sync endpoints and worker threads
    share the engine while each keeps its own session.

    The pool has no upper limit. A request keeps its connection from its first query until
    its response is validated, and FastAPI validates in the same 40-thread pool that runs the
    endpoints. With a cap, finished requests hold every connection while they wait for a
    thread, and every thread waits for a connection: a deadlock until the pool timeout, at any
    cap that enough requests can fill. A SQLite connection is only a few file handles, and the
    server's ``--limit-concurrency`` (``Dockerfile``) bounds how many can be open.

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

    engine = create_engine(
        url, connect_args={"check_same_thread": False}, max_overflow=UNLIMITED_OVERFLOW
    )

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


def seed_pending(connection: Connection) -> bool:
    """Tell whether startup created this database and the seed has not run on it yet."""
    return connection.exec_driver_sql("PRAGMA user_version").scalar_one() == SEED_PENDING


def mark_seed_pending(connection: Connection, pending: bool) -> None:
    """Record whether the seed still has to run, in the connection's open transaction."""
    version = SEED_PENDING if pending else SEED_NOT_PENDING
    connection.exec_driver_sql(f"PRAGMA user_version = {version}")


def get_session(engine: EngineDep) -> Iterator[Session]:
    """FastAPI dependency: one session per request, closed afterwards.

    Args:
        engine: The app's database engine (each app instance owns its own database).

    Yields:
        An open session bound to the app's engine.
    """
    with Session(engine) as session:
        yield session


def get_write_session(engine: EngineDep) -> Iterator[Session]:
    """FastAPI dependency: one session holding SQLite's write lock before its first lookup.

    Developer note: mutating routes that read a row or parent before writing otherwise race a
    concurrent delete and raise IntegrityError or StaleDataError (HTTP 500) instead of 404.

    Args:
        engine: The app's database engine.

    Yields:
        An open session with an active write transaction.
    """
    with Session(engine) as session:
        begin_write(session.connection())
        yield session
