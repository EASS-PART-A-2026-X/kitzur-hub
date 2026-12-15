"""Course material table and schemas."""

from collections.abc import Sequence
from datetime import datetime
from enum import StrEnum
from typing import ClassVar

from sqlalchemy import UniqueConstraint
from sqlmodel import Field, SQLModel

from app.models.common import SHA256_HEX_LENGTH, UpdateSchema

# Longest stored file name; longer upload names are cut to this.
FILENAME_MAX = 200
# Plausible exam years: catches a typo such as 226 without limiting real courses.
EXAM_YEAR_MIN = 2000
EXAM_YEAR_MAX = 2100


class MaterialKind(StrEnum):
    """What a course material document is."""

    SYLLABUS = "syllabus"
    PAST_EXAM = "past_exam"


class ExamTerm(StrEnum):
    """When a past exam was held: semester and sitting (moed)."""

    SEM_A_MOED_A = "sem_a_moed_a"
    SEM_A_MOED_B = "sem_a_moed_b"
    SEM_A_MOED_C = "sem_a_moed_c"
    SEM_B_MOED_A = "sem_b_moed_a"
    SEM_B_MOED_B = "sem_b_moed_b"
    SEM_B_MOED_C = "sem_b_moed_c"
    SUMMER_MOED_A = "summer_moed_a"
    SUMMER_MOED_B = "summer_moed_b"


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


class Material(MaterialBase, table=True):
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
    created_at: datetime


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
    then the upload time and id, so the order is total and stable.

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
            EXAM_TERM_RANK[m.exam_term] if m.exam_term else 0,
            m.created_at,
            m.id or 0,
        ),
        reverse=True,
    )
