"""What the file upload routes share: the size limit and the duplicate refusal."""

from collections.abc import Callable, Iterator
from contextlib import contextmanager

from fastapi import HTTPException, UploadFile, status
from pydantic import BaseModel
from sqlalchemy.exc import IntegrityError
from sqlmodel import Session, select

from app import messages
from app.models.lecture import Lecture
from app.models.material import Material

# Real transcripts and course PDFs stay well under this; larger files are almost always a mistake.
MAX_UPLOAD_MEGABYTES = 5
BYTES_PER_MEGABYTE = 1024 * 1024
MAX_UPLOAD_BYTES = MAX_UPLOAD_MEGABYTES * BYTES_PER_MEGABYTE


def read_upload(file: UploadFile) -> bytes:
    """Read an uploaded file, never more than one byte past the limit.

    Args:
        file: The uploaded file.

    Returns:
        Its bytes.

    Raises:
        HTTPException: 413 when the file is larger than ``MAX_UPLOAD_BYTES``.
    """
    data = file.file.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(
            status.HTTP_413_CONTENT_TOO_LARGE,
            messages.FILE_TOO_LARGE.format(megabytes=MAX_UPLOAD_MEGABYTES),
        )
    return data


@contextmanager
def refuse_duplicate(
    session: Session, row: Lecture | Material, conflict: Callable[[int], BaseModel]
) -> Iterator[None]:
    """Save ``row`` in the ``with`` block, or answer 409 when its course has the same content.

    Developer note: the first check gives the usual answer. Two simultaneous uploads can both
    pass it, and then the unique constraint stops the second one, so that error is checked again.

    Args:
        session: Request session; the block adds the row and commits.
        row: The unsaved row.
        conflict: Builds the 409 detail from the existing row's id.

    Raises:
        HTTPException: 409 when the course already has a row with the same ``sha256``.
    """
    model = type(row)
    same_content = select(model.id).where(
        model.course_id == row.course_id, model.sha256 == row.sha256
    )

    def check() -> None:
        """Raise the 409 when the existing row is there."""
        existing = session.exec(same_content).first()
        if existing is not None:
            raise HTTPException(status.HTTP_409_CONFLICT, conflict(existing).model_dump())

    check()
    try:
        yield
    except IntegrityError:
        session.rollback()
        check()
        raise
