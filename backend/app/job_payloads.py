"""Typed job input and result per job kind, and the public job shape built from them.

Developer note: ``Job.input`` and ``Job.result`` are JSON columns. These models are the
only shapes written there and read back, so a job of one kind can never carry another
kind's payload, and the API schema tells the frontend exactly what each kind returns.
"""

from datetime import datetime
from typing import Annotated, Literal, Self

from kitzur_contracts.enums import SpeakerRole
from kitzur_contracts.limits import MAX_CITATIONS, PRACTICE_GENERATE_MAX, QUESTION_MAX
from kitzur_contracts.questions import AnswerType
from pydantic import BaseModel, Field, TypeAdapter, model_validator

from app import messages
from app.models.job import Job, JobKind, JobStatus
from app.models.mock_exam import MOCK_EXAM_TITLE_MAX


class GeneralAnswerInput(BaseModel):
    """What a general-answer job was asked."""

    question: str = Field(min_length=1, max_length=QUESTION_MAX)


class GeneralAnswerResult(BaseModel):
    """A general-knowledge answer."""

    answer: str


class AskLectureInput(BaseModel):
    """What an ask-the-lecture job was asked, optionally scoped to one lecture."""

    question: str = Field(min_length=1, max_length=QUESTION_MAX)
    lecture_id: int | None = Field(default=None, ge=1)


class CitationPublic(BaseModel):
    """A citation resolved to a stored transcript segment."""

    lecture_id: int
    lecture_title: str
    seg_index: int = Field(ge=0)
    start_sec: float = Field(ge=0, allow_inf_nan=False)
    end_sec: float = Field(ge=0, allow_inf_nan=False)
    speaker: SpeakerRole
    quote: str


class AskLectureResult(BaseModel):
    """A grounded answer with its citations, or a general answer when the lectures lack one."""

    supported: bool
    answer: str | None
    citations: list[CitationPublic] = Field(max_length=MAX_CITATIONS)
    general_answer: str | None

    @model_validator(mode="after")
    def _check_shape(self) -> Self:
        """Keep the two legal shapes apart: cited lecture answer, or uncited general answer.

        Raises:
            ValueError: The fields mix the two shapes.
        """
        if self.supported:
            if not (self.answer and self.citations) or self.general_answer is not None:
                raise ValueError(messages.SUPPORTED_ANSWER_SHAPE)
        elif self.answer is not None or self.citations or not self.general_answer:
            raise ValueError(messages.UNSUPPORTED_ANSWER_SHAPE)
        return self


class ExtractTemplateInput(BaseModel):
    """What an extract-template job was asked. The course is the job's own ``course_id``."""


class ExtractTemplateResult(BaseModel):
    """The exam template an extraction saved."""

    template_id: int = Field(ge=1)


class GenerateMockExamInput(BaseModel):
    """What a mock exam job was asked: an optional title (numbered by default)."""

    title: str | None = Field(default=None, min_length=1, max_length=MOCK_EXAM_TITLE_MAX)


class GenerateMockExamResult(BaseModel):
    """The mock exam a generation saved."""

    mock_exam_id: int = Field(ge=1)


class AnalyzeLectureInput(BaseModel):
    """What a lecture analysis job was asked: the lecture to summarize, scan and quiz."""

    lecture_id: int = Field(ge=1)


class AnalyzeLectureResult(BaseModel):
    """What a lecture analysis saved."""

    lecture_id: int = Field(ge=1)
    sections: int = Field(ge=1)
    radar_hits: int = Field(ge=0)
    cards_saved: int = Field(default=0, ge=0)
    tasks_saved: int = Field(default=0, ge=0)


class GeneratePracticeInput(BaseModel):
    """What a practice generation job was asked: how many cards, of which answer types.

    ``lecture_id`` None means the course's newest lecture with a transcript.
    """

    lecture_id: int | None = Field(default=None, ge=1)
    answer_types: list[AnswerType] = Field(min_length=1, max_length=len(AnswerType))
    count: int = Field(ge=1, le=PRACTICE_GENERATE_MAX)


class GeneratePracticeResult(BaseModel):
    """The practice questions a generation saved."""

    cards_saved: int = Field(ge=0)
    question_ids: list[int] = Field(default_factory=list, max_length=PRACTICE_GENERATE_MAX)


class _JobPublicBase(BaseModel):
    """Fields every job shows, whatever its kind."""

    id: int
    status: JobStatus
    course_id: int | None
    attempt: int
    error: str | None
    created_at: datetime
    finished_at: datetime | None


class GeneralAnswerJobPublic(_JobPublicBase):
    """A general-answer job."""

    kind: Literal[JobKind.GENERAL_ANSWER]
    input: GeneralAnswerInput
    result: GeneralAnswerResult | None


class AskLectureJobPublic(_JobPublicBase):
    """An ask-the-lecture job."""

    kind: Literal[JobKind.ASK_LECTURE]
    input: AskLectureInput
    result: AskLectureResult | None


class ExtractTemplateJobPublic(_JobPublicBase):
    """An extract-template job."""

    kind: Literal[JobKind.EXTRACT_TEMPLATE]
    input: ExtractTemplateInput
    result: ExtractTemplateResult | None


class GenerateMockExamJobPublic(_JobPublicBase):
    """A mock exam generation job."""

    kind: Literal[JobKind.GENERATE_MOCK_EXAM]
    input: GenerateMockExamInput
    result: GenerateMockExamResult | None


class AnalyzeLectureJobPublic(_JobPublicBase):
    """A lecture analysis job."""

    kind: Literal[JobKind.ANALYZE_LECTURE]
    input: AnalyzeLectureInput
    result: AnalyzeLectureResult | None


class GeneratePracticeJobPublic(_JobPublicBase):
    """A practice generation job."""

    kind: Literal[JobKind.GENERATE_PRACTICE]
    input: GeneratePracticeInput
    result: GeneratePracticeResult | None


JobPublic = Annotated[
    GeneralAnswerJobPublic
    | AskLectureJobPublic
    | ExtractTemplateJobPublic
    | GenerateMockExamJobPublic
    | AnalyzeLectureJobPublic
    | GeneratePracticeJobPublic,
    Field(discriminator="kind"),
]

_JOB_PUBLIC: TypeAdapter[JobPublic] = TypeAdapter(JobPublic)


def job_public(job: Job) -> JobPublic:
    """Build the typed public view of a stored job.

    Args:
        job: Stored job row.

    Returns:
        The job shape for its kind, with input and result validated.
    """
    return _JOB_PUBLIC.validate_python(job, from_attributes=True)
