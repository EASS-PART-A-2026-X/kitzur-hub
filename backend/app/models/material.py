"""Course material table and schemas."""

from collections.abc import Sequence
from datetime import datetime
from enum import StrEnum
from typing import ClassVar

from kitzur_contracts.enums import ExamTerm
from kitzur_contracts.limits import EXAM_YEAR_MAX, EXAM_YEAR_MIN, FILENAME_MAX
from sqlalchemy import UniqueConstraint
from sqlmodel import Field, Session, SQLModel, select

from app.models.common import SHA256_HEX_LENGTH, DemoFlag, UpdateSchema, UTCDateTime


class MaterialKind(StrEnum):
    """What a course material document is."""

    SYLLABUS = "syllabus"
    PAST_EXAM = "past_exam"


# Chronological order within one academic year: semester A, then B, then summer.
EXAM_TERM_RANK: dict[ExamTerm, int] = {term: rank for rank, term in enumerate(ExamTerm, start=1)}


class MaterialBase(SQLModel):
    """Fields the user can see and edit on a material.

    ``exam_year`` and ``exam_term`` describe past exams only; the routes reject them elsewhere.
    """

    kind: MaterialKind
    filename: str = Field(min_length=1, max_length=FILENAME_MAX)
    exam_year: int | None = Field(default=None, ge=EXAM_YEAR_MIN, le=EXAM_YEAR_MAX)
    exam_term: ExamTerm | None = None


class Material(MaterialBase, DemoFlag, table=True):
    """A syllabus or past exam, stored as extracted text (the file itself is not kept).

    ``sha256`` hashes the extracted text and is unique per course, so the same
    document uploaded twice is detected even under another file name.
    """

    __table_args__ = (UniqueConstraint("course_id", "sha256"),)

    id: int | None = Field(default=None, primary_key=True)
    course_id: int = Field(foreign_key="course.id", index=True, ondelete="CASCADE")
    text: str
    page_count: int | None = Field(default=None, ge=1)
    image_count: int | None = Field(default=None, ge=0)
    sha256: str = Field(min_length=SHA256_HEX_LENGTH, max_length=SHA256_HEX_LENGTH)
    created_at: datetime = Field(sa_type=UTCDateTime)


class MaterialUpdate(UpdateSchema):
    """PATCH /materials/{id} body: fix the kind, the display name or a past exam's date."""

    NOT_NULL: ClassVar[frozenset[str]] = frozenset({"kind", "filename"})

    kind: MaterialKind | None = None
    filename: str | None = Field(default=None, min_length=1, max_length=FILENAME_MAX)
    exam_year: int | None = Field(default=None, ge=EXAM_YEAR_MIN, le=EXAM_YEAR_MAX)
    exam_term: ExamTerm | None = None


class MaterialPublic(MaterialBase):
    """Material in list responses: metadata only."""

    id: int
    course_id: int
    page_count: int | None
    image_count: int | None
    char_count: int
    created_at: datetime


class MaterialDetail(MaterialPublic):
    """Material in single-item responses, including the extracted text."""

    text: str


def order_past_exams(materials: Sequence[Material]) -> list[Material]:
    """Sort past exams newest first.

    Developer note: an exam with a year beats one without; within a year the term decides,
    then the upload time and id, so the order is total and stable. A term without a year says
    nothing about age, so undated exams order by upload time only.

    Args:
        materials: Past exam rows.

    Returns:
        The rows, newest first.
    """
    return sorted(
        materials,
        key=lambda m: (
            m.exam_year is not None,
            m.exam_year or 0,
            EXAM_TERM_RANK[m.exam_term] if m.exam_year is not None and m.exam_term else 0,
            m.created_at,
            m.id or 0,
        ),
        reverse=True,
    )


def list_past_exams(session: Session, course_id: int) -> list[Material]:
    """Return a course's past exams, newest first.

    Args:
        session: Open session.
        course_id: The course.

    Returns:
        Its past exams in ``order_past_exams`` order.
    """
    query = select(Material).where(
        Material.course_id == course_id, Material.kind == MaterialKind.PAST_EXAM
    )
    return order_past_exams(session.exec(query).all())
