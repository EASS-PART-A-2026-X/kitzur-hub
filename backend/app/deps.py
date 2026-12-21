"""Shared path and query dependencies."""

from collections.abc import Callable
from typing import Annotated

from fastapi import Depends, HTTPException, Path, Query, status
from sqlmodel import Session

from app import messages
from app.ai_client import AIFactoryDep
from app.db import get_session

SessionDep = Annotated[Session, Depends(get_session)]
# One page is enough for a course's lists; a hard cap keeps one request cheap.
PAGE_SIZE_MAX = 100
PAGE_SIZE_DEFAULT = 50
Limit = Annotated[int, Query(ge=1, le=PAGE_SIZE_MAX)]
# SQLite stores an integer in at most 8 bytes, and binding a larger Python int raises
# OverflowError (a 500), so ids and offsets stop at the largest signed 64-bit integer.
SQLITE_INT_MAX = 2**63 - 1
Offset = Annotated[int, Query(ge=0, le=SQLITE_INT_MAX)]
# A row id in a path: ids start at 1, so anything else is a 422 before the database is asked.
ItemId = Annotated[int, Path(ge=1, le=SQLITE_INT_MAX)]
# An optional row id filter in a query string, with the same bounds.
ItemIdQuery = Annotated[int | None, Query(ge=1, le=SQLITE_INT_MAX)]


def get_or_404[T](session: Session, model: type[T], item_id: int) -> T:
    """Load a row by primary key or raise 404.

    Args:
        session: Open session.
        model: Table class.
        item_id: Primary key.

    Returns:
        The row.

    Raises:
        HTTPException: 404 naming the resource when it does not exist.
    """
    item = session.get(model, item_id)
    if item is None:
        raise HTTPException(
            status.HTTP_404_NOT_FOUND,
            messages.NOT_FOUND.format(resource=model.__name__, item_id=item_id),
        )
    return item


def get_ai_check(make_ai: AIFactoryDep) -> Callable[[], None]:
    """FastAPI dependency: a check that the AI service answers.

    Developer note: the route calls the check itself (instead of the dependency running it),
    so it stays after the route's own 404 checks, the order the API always had.

    Args:
        make_ai: Opens an AI service client.

    Returns:
        A callable that raises ``AIServiceUnavailable`` when the AI service is down or slow.
    """

    def check() -> None:
        """Open a client, ask for health, and close it."""
        ai = make_ai()
        try:
            ai.health()
        finally:
            ai.close()

    return check


RequireAI = Annotated[Callable[[], None], Depends(get_ai_check)]
