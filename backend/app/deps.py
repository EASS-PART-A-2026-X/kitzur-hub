"""Shared path and query dependencies."""

from collections.abc import Callable
from typing import Annotated

from fastapi import Depends, HTTPException, Query, status
from sqlmodel import Session

from app import messages
from app.ai_client import AIFactoryDep
from app.db import get_session

SessionDep = Annotated[Session, Depends(get_session)]
# One page is enough for a course's lists; a hard cap keeps one request cheap.
PAGE_SIZE_MAX = 100
PAGE_SIZE_DEFAULT = 50
Limit = Annotated[int, Query(ge=1, le=PAGE_SIZE_MAX)]
Offset = Annotated[int, Query(ge=0)]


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
