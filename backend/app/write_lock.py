"""SQLite's write lock, taken before reading what a write depends on."""

from sqlalchemy import Connection

from app.settings import SQLITE_DIALECT


def begin_write(connection: Connection) -> None:
    """Take SQLite's write lock now, so everything up to the commit is one atomic step.

    Developer note: the SQLite driver opens a transaction only before INSERT, UPDATE or DELETE,
    so without this a failed migration would keep the tables and columns it already changed.

    Args:
        connection: Open connection; the caller commits.
    """
    if connection.dialect.name == SQLITE_DIALECT:
        connection.exec_driver_sql("BEGIN IMMEDIATE")
