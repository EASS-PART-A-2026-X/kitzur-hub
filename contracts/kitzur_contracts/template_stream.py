"""The backend to AI service contract of template extraction: request body and stream events."""

from typing import Annotated, Literal

from pydantic import BaseModel, Field

from kitzur_contracts.ai_stream import Failed, Progress, Started, ValidatorRetry
from kitzur_contracts.limits import TEMPLATE_EXTRACT_MAX_EXAMS
from kitzur_contracts.stimuli import FORBID
from kitzur_contracts.templates import ExamTemplateSpec


class TemplateExtractExam(BaseModel):
    """One past exam's text, with its recency and how much it weighs in the template."""

    model_config = FORBID

    material_id: int = Field(ge=1)
    filename: str = Field(min_length=1)
    exam_year: int | None = None
    exam_term: str | None = None
    weight: float = Field(gt=0, le=1.0)
    text: str = Field(min_length=1)


class TemplateExtractRequest(BaseModel):
    """A course's past exams, newest first, to extract one exam template from."""

    model_config = FORBID

    course_name: str = Field(min_length=1)
    exams: list[TemplateExtractExam] = Field(min_length=1, max_length=TEMPLATE_EXTRACT_MAX_EXAMS)


class TemplateResult(BaseModel):
    """The validated template. Always the last event of a successful stream."""

    type: Literal["result"] = "result"
    template: ExamTemplateSpec


TemplateStreamEvent = Annotated[
    Started | Progress | ValidatorRetry | TemplateResult | Failed, Field(discriminator="type")
]
