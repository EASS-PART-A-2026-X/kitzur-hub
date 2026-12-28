"""Exam template table and schemas: one editable exam structure per course (stage 3.7)."""

from datetime import datetime

from kitzur_contracts.templates import ExamTemplateSpec, template_total_points
from pydantic import FiniteFloat, TypeAdapter
from sqlalchemy import Column
from sqlmodel import Field, SQLModel

from app.models.common import STRICT, DemoFlag, TypedJson, UTCDateTime

EXAM_TEMPLATE_SPEC = TypeAdapter(ExamTemplateSpec)
INT_LIST = TypeAdapter(list[int])


class ExamTemplate(DemoFlag, table=True):
    """A course's exam template, extracted from past exams or written by hand.

    ``source_material_ids`` names the past exams an extraction read (empty when written by
    hand). An extraction saves the template unconfirmed; the owner confirms it after review.
    """

    id: int | None = Field(default=None, primary_key=True)
    course_id: int = Field(foreign_key="course.id", unique=True, index=True, ondelete="CASCADE")
    spec: ExamTemplateSpec = Field(sa_column=Column(TypedJson(EXAM_TEMPLATE_SPEC), nullable=False))
    source_material_ids: list[int] = Field(
        default_factory=list, sa_column=Column(TypedJson(INT_LIST), nullable=False)
    )
    confirmed: bool = False
    confirmed_at: datetime | None = Field(default=None, sa_type=UTCDateTime)
    updated_at: datetime = Field(sa_type=UTCDateTime)


class ExamTemplatePut(SQLModel):
    """PUT /courses/{id}/exam-template body: the whole template, optionally confirmed at once."""

    model_config = STRICT

    spec: ExamTemplateSpec
    confirm: bool = False


class ExamTemplatePublic(SQLModel):
    """An exam template as returned by the API, with its total points before the cap."""

    id: int
    course_id: int
    spec: ExamTemplateSpec
    total_points: FiniteFloat
    source_material_ids: list[int]
    confirmed: bool
    confirmed_at: datetime | None
    updated_at: datetime


class ExamTemplateState(SQLModel):
    """GET /courses/{id}/exam-template: the template, if any, and how many past exams exist."""

    template: ExamTemplatePublic | None
    past_exam_count: int


def to_public(row: ExamTemplate) -> ExamTemplatePublic:
    """Build the API view of a stored template.

    Args:
        row: Table row.

    Returns:
        The template with its total points.
    """
    return ExamTemplatePublic.model_validate(
        row, update={"total_points": template_total_points(row.spec)}
    )
