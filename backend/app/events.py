"""Job event types, failure reasons and the typed data of every stored job event.

Developer note: one model per event type keeps each measured fact named and typed, so a
renamed or missing fact fails validation instead of reaching the UI as ``undefined``.
"""

from enum import StrEnum
from typing import Annotated, Literal

from kitzur_contracts.enums import AnswerMode
from pydantic import Field

from app.events_base import EventDataBase, JobEventType
from app.events_lecture import (
    ChunkStarted,
    ChunkSummarized,
    LectureAnalyzed,
    RadarClassified,
    RadarScanned,
    SummaryPlanBuilt,
    SummaryWritten,
    TasksExtracted,
)
from app.models.common import JsonObject

__all__ = [
    "AIRequestSent",
    "AnswerSaved",
    "AttemptStarted",
    "CardsWritten",
    "CharsReceived",
    "ChunkStarted",
    "ChunkSummarized",
    "ExamPlanBuilt",
    "FailureReason",
    "JobEventData",
    "JobEventType",
    "JobFailed",
    "LeaseExpired",
    "LectureAnalyzed",
    "MaterialsLoaded",
    "MockExamSaved",
    "PracticeGenerated",
    "QuestionDropped",
    "QuestionRetried",
    "QuestionStarted",
    "QuestionVerified",
    "Queued",
    "RadarClassified",
    "RadarScanned",
    "RetryScheduled",
    "SegmentsRetrieved",
    "SummaryPlanBuilt",
    "SummaryWritten",
    "TasksExtracted",
    "TemplateSaved",
    "ValidatorRetried",
    "stored_facts",
]


class FailureReason(StrEnum):
    """Why a job attempt failed, recorded on ``retry_scheduled`` and ``failed`` events."""

    TIMEOUT = "timeout"
    AI_UNAVAILABLE = "ai_unavailable"
    AI_BAD_OUTPUT = "ai_bad_output"
    INVALID_CITATION = "invalid_citation"
    CRASH = "crash"
    NO_LECTURES = "no_lectures"
    LEASE_EXPIRED = "lease_expired"
    MAX_ATTEMPTS = "max_attempts"


class Queued(EventDataBase):
    """The job entered the queue at ``position`` (1 = next)."""

    type: Literal[JobEventType.QUEUED] = JobEventType.QUEUED
    position: int = Field(ge=1)


class AttemptStarted(EventDataBase):
    """A worker claimed the job; earlier attempts' steps no longer apply."""

    type: Literal[JobEventType.ATTEMPT_STARTED] = JobEventType.ATTEMPT_STARTED
    attempt: int = Field(ge=1)


class SegmentsRetrieved(EventDataBase):
    """Search found ``segments`` excerpts in ``lectures`` lectures."""

    type: Literal[JobEventType.SEGMENTS_RETRIEVED] = JobEventType.SEGMENTS_RETRIEVED
    segments: int = Field(ge=0)
    lectures: int = Field(ge=0)


class AIRequestSent(EventDataBase):
    """The AI service started the model request."""

    type: Literal[JobEventType.AI_REQUEST_SENT] = JobEventType.AI_REQUEST_SENT
    model: str
    mode: AnswerMode


class CharsReceived(EventDataBase):
    """Characters of model output received so far (a measured count)."""

    type: Literal[JobEventType.CHARS_RECEIVED] = JobEventType.CHARS_RECEIVED
    chars: int = Field(ge=0)


class ValidatorRetried(EventDataBase):
    """The AI service rejected an answer and asked the model again."""

    type: Literal[JobEventType.VALIDATOR_RETRY] = JobEventType.VALIDATOR_RETRY
    retry: int = Field(ge=1)
    reason: str


class RetryScheduled(EventDataBase):
    """The attempt failed and the job waits ``delay_seconds`` before the next one."""

    type: Literal[JobEventType.RETRY_SCHEDULED] = JobEventType.RETRY_SCHEDULED
    attempt: int = Field(ge=1)
    delay_seconds: int = Field(ge=0)
    reason: FailureReason


class LeaseExpired(EventDataBase):
    """The worker running ``attempt`` stopped renewing its lease."""

    type: Literal[JobEventType.LEASE_EXPIRED] = JobEventType.LEASE_EXPIRED
    attempt: int = Field(ge=1)


class AnswerSaved(EventDataBase):
    """The job's answer was saved. The ask pipeline also records its citation counts."""

    type: Literal[JobEventType.ANSWER_SAVED] = JobEventType.ANSWER_SAVED
    chars: int = Field(ge=0)
    supported: bool | None = None
    citations: int | None = Field(default=None, ge=0)
    quotes_dropped: int | None = Field(default=None, ge=0)


class MaterialsLoaded(EventDataBase):
    """The pipeline read ``exams`` past exams; ``newest_material_id`` weighs most."""

    type: Literal[JobEventType.MATERIALS_LOADED] = JobEventType.MATERIALS_LOADED
    exams: int = Field(ge=1)
    newest_material_id: int = Field(ge=1)


class TemplateSaved(EventDataBase):
    """The extracted exam template was saved, unconfirmed."""

    type: Literal[JobEventType.TEMPLATE_SAVED] = JobEventType.TEMPLATE_SAVED
    questions: int = Field(ge=1)
    parts: int = Field(ge=1)
    total_points: float = Field(gt=0, allow_inf_nan=False)


class ExamPlanBuilt(EventDataBase):
    """The mock exam generator ordered the template's ``total_questions`` questions."""

    type: Literal[JobEventType.EXAM_PLAN_BUILT] = JobEventType.EXAM_PLAN_BUILT
    total_questions: int = Field(ge=1)
    template_id: int = Field(ge=1)


class _QuestionStep(EventDataBase):
    """Which question of the plan a mock exam step is about (``index`` counts from 1)."""

    index: int = Field(ge=1)
    total: int = Field(ge=1)
    question_id: str


class QuestionStarted(_QuestionStep):
    """The generator started writing one template question."""

    type: Literal[JobEventType.QUESTION_STARTED] = JobEventType.QUESTION_STARTED
    topic: str


class QuestionRetried(_QuestionStep):
    """A generated question failed a check and is written again with the reason as feedback."""

    type: Literal[JobEventType.QUESTION_RETRIED] = JobEventType.QUESTION_RETRIED
    retry: int = Field(ge=1)
    reason: str


class QuestionVerified(_QuestionStep):
    """A generated question passed every check: solver parts, double-solved parts, citations."""

    type: Literal[JobEventType.QUESTION_VERIFIED] = JobEventType.QUESTION_VERIFIED
    solver_parts: int = Field(ge=0)
    double_solved_parts: int = Field(ge=0)
    citations: int = Field(ge=0)


class QuestionDropped(_QuestionStep):
    """A question is left out of the mock exam."""

    type: Literal[JobEventType.QUESTION_DROPPED] = JobEventType.QUESTION_DROPPED
    reason: str


class MockExamSaved(EventDataBase):
    """The mock exam was saved with ``questions_saved`` of the template's questions."""

    type: Literal[JobEventType.MOCK_EXAM_SAVED] = JobEventType.MOCK_EXAM_SAVED
    mock_exam_id: int = Field(ge=1)
    questions_saved: int = Field(ge=1)
    questions_total: int = Field(ge=1)
    warnings: int = Field(ge=0)


class CardsWritten(EventDataBase):
    """``cards`` grounded practice cards were written."""

    type: Literal[JobEventType.CARDS_WRITTEN] = JobEventType.CARDS_WRITTEN
    cards: int = Field(ge=1)


class PracticeGenerated(EventDataBase):
    """``cards_saved`` practice questions made on demand were saved for the lecture."""

    type: Literal[JobEventType.PRACTICE_GENERATED] = JobEventType.PRACTICE_GENERATED
    lecture_id: int = Field(ge=1)
    cards_saved: int = Field(ge=1)


class JobFailed(EventDataBase):
    """The job failed for good."""

    type: Literal[JobEventType.FAILED] = JobEventType.FAILED
    reason: FailureReason


JobEventData = Annotated[
    Queued
    | AttemptStarted
    | SegmentsRetrieved
    | AIRequestSent
    | CharsReceived
    | ValidatorRetried
    | RetryScheduled
    | LeaseExpired
    | AnswerSaved
    | MaterialsLoaded
    | TemplateSaved
    | ExamPlanBuilt
    | QuestionStarted
    | QuestionRetried
    | QuestionVerified
    | QuestionDropped
    | MockExamSaved
    | RadarScanned
    | RadarClassified
    | SummaryPlanBuilt
    | ChunkStarted
    | ChunkSummarized
    | SummaryWritten
    | CardsWritten
    | TasksExtracted
    | LectureAnalyzed
    | PracticeGenerated
    | JobFailed,
    Field(discriminator="type"),
]


def stored_facts(data: EventDataBase) -> JsonObject:
    """Return the facts stored in ``JobEvent.data``: the event without its type.

    Args:
        data: Typed event data.

    Returns:
        JSON-ready facts; ``None`` values of optional facts are left out.
    """
    return data.model_dump(mode="json", exclude={"type"}, exclude_none=True)
