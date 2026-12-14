"""The ``segment_fts`` FTS5 table as SQLAlchemy Core objects, and the query pieces built on it.

Developer note: the virtual table comes from the baseline migration and has no SQLModel class,
so it is described here once with ``table()`` / ``column()``; every search and index statement
builds on these objects instead of SQL strings.
"""

from sqlalchemy import ColumnElement, column, func, literal_column, table

segment_fts = table(
    "segment_fts",
    column("text"),
    column("course_id"),
    column("lecture_id"),
    column("seg_index"),
)
# FTS5 matches and ranks against the table itself, referenced by its bare name.
FTS_TABLE = literal_column(segment_fts.name)
MATCH = "MATCH"
OR = " OR "


def scope(course_id: int, lecture_id: int | None) -> list[ColumnElement[bool]]:
    """Return the WHERE clauses limiting rows to a course and optionally one lecture.

    Args:
        course_id: Course to search in.
        lecture_id: Optional single lecture.

    Returns:
        Clauses to pass to ``where(*...)``.
    """
    clauses = [segment_fts.c.course_id == course_id]
    if lecture_id is not None:
        clauses.append(segment_fts.c.lecture_id == lecture_id)
    return clauses


def phrase(token: str) -> str:
    """Quote one token as an FTS5 phrase, escaping embedded quotes.

    Args:
        token: Query word.

    Returns:
        The token inside double quotes.
    """
    return '"' + token.replace('"', '""') + '"'


def matches(query: str) -> ColumnElement[bool]:
    """Return the ``segment_fts MATCH :query`` clause.

    Args:
        query: An FTS5 query string.

    Returns:
        The clause.
    """
    return FTS_TABLE.op(MATCH)(query)


def bm25() -> ColumnElement[float]:
    """Return the ``bm25(segment_fts)`` score; more negative is a stronger match."""
    return func.bm25(FTS_TABLE)
