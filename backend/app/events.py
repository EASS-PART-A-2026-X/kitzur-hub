"""Job event types, failure reasons and the typed data of every stored job event.

Developer note: one model per event type keeps each measured fact named and typed, so a
renamed or missing fact fails validation instead of reaching the UI as ``undefined``.
"""

from enum import StrEnum
from typing import Annotated, Literal

from kitzur_contracts.enums import AnswerMode
from pydantic import BaseModel, ConfigDict, Field

from app.models.common import JsonObject


class JobEventType(StrEnum):
    """What a stored job event records. Also the SSE ``event:`` name."""

    QUEUED = "queued"
    ATTEMPT_STARTED = "attempt_started"
    SEGMENTS_RETRIEVED = "segments_retrieved"
    AI_REQUEST_SENT = "ai_request_sent"
    CHARS_RECEIVED = "chars_received"
    VALIDATOR_RETRY = "validator_retry"
    RETRY_SCHEDULED = "retry_scheduled"
    LEASE_EXPIRED = "lease_expired"
    ANSWER_SAVED = "answer_saved"
    MATERIALS_LOADED = "materials_loaded"
    TEMPLATE_SAVED = "template_saved"
    EXAM_PLAN_BUILT = "exam_plan_built"
    QUESTION_STARTED = "question_started"
    QUESTION_RETRIED = "question_retried"
    QUESTION_VERIFIED = "question_verified"
    QUESTION_DROPPED = "question_dropped"
    MOCK_EXAM_SAVED = "mock_exam_saved"
    RADAR_SCANNED = "radar_scanned"
    RADAR_CLASSIFIED = "radar_classified"
    CHUNK_SUMMARIZED = "chunk_summarized"
    LECTURE_ANALYZED = "lecture_analyzed"
    FAILED = "failed"


class FailureReason(StrEnum):
    """Why a job attempt failed, recorded on ``retry_scheduled`` and ``failed`` events."""

    TIMEOUT = "timeout"
    AI_UNAVAILABLE = "ai_unavailable"
    AI_BAD_OUTPUT = "ai_bad_output"
    INVALID_CITATION = "invalid_citation"
    CRASH = "crash"
    LEASE_EXPIRED = "lease_expired"
    MAX_ATTEMPTS = "max_attempts"


class _EventData(BaseModel):
    """Base of every event's data: unknown facts are rejected."""

    model_config = ConfigDict(extra="forbid")


class Queued(_EventData):
    """The job entered the queue at ``position`` (1 = next)."""

    type: Literal[JobEventType.QUEUED] = JobEventType.QUEUED
    position: int = Field(ge=1)


class AttemptStarted(_EventData):
    """A worker claimed the job; earlier attempts' steps no longer apply."""

    type: Literal[JobEventType.ATTEMPT_STARTED] = JobEventType.ATTEMPT_STARTED
    attempt: int = Field(ge=1)


class SegmentsRetrieved(_EventData):
    """Search found ``segments`` excerpts in ``lectures`` lectures."""

    type: Literal[JobEventType.SEGMENTS_RETRIEVED] = JobEventType.SEGMENTS_RETRIEVED
    segments: int = Field(ge=0)
    lectures: int = Field(ge=0)


class AIRequestSent(_EventData):
    """The AI service started the model request."""

    type: Literal[JobEventType.AI_REQUEST_SENT] = JobEventType.AI_REQUEST_SENT
    model: str
    mode: AnswerMode


class CharsReceived(_EventData):
    """Characters of model output received so far (a measured count)."""

    type: Literal[JobEventType.CHARS_RECEIVED] = JobEventType.CHARS_RECEIVED
    chars: int = Field(ge=0)


class ValidatorRetried(_EventData):
    """The AI service rejected an answer and asked the model again."""

    type: Literal[JobEventType.VALIDATOR_RETRY] = JobEventType.VALIDATOR_RETRY
    retry: int = Field(ge=1)
    reason: str


class RetryScheduled(_EventData):
    """The attempt failed and the job waits ``delay_seconds`` before the next one."""

    type: Literal[JobEventType.RETRY_SCHEDULED] = JobEventType.RETRY_SCHEDULED
    attempt: int = Field(ge=1)
    delay_seconds: int = Field(ge=0)
    reason: FailureReason


class LeaseExpired(_EventData):
    """The worker running ``attempt`` stopped renewing its lease."""

    type: Literal[JobEventType.LEASE_EXPIRED] = JobEventType.LEASE_EXPIRED
    attempt: int = Field(ge=1)


class AnswerSaved(_EventData):
    """The job's answer was saved. The ask pipeline also records its citation counts."""

    type: Literal[JobEventType.ANSWER_SAVED] = JobEventType.ANSWER_SAVED
    chars: int = Field(ge=0)
    supported: bool | None = None
    citations: int | None = Field(default=None, ge=0)
    quotes_dropped: int | None = Field(default=None, ge=0)


class MaterialsLoaded(_EventData):
    """The pipeline read ``exams`` past exams; ``newest_material_id`` weighs most."""

    type: Literal[JobEventType.MATERIALS_LOADED] = JobEventType.MATERIALS_LOADED
    exams: int = Field(ge=1)
    newest_material_id: int = Field(ge=1)


class TemplateSaved(_EventData):
    """The extracted exam template was saved, unconfirmed."""

    type: Literal[JobEventType.TEMPLATE_SAVED] = JobEventType.TEMPLATE_SAVED
    questions: int = Field(ge=1)
    parts: int = Field(ge=1)
    total_points: float = Field(gt=0, allow_inf_nan=False)


class ExamPlanBuilt(_EventData):
    """The mock exam generator ordered the template's ``total_questions`` questions."""

    type: Literal[JobEventType.EXAM_PLAN_BUILT] = JobEventType.EXAM_PLAN_BUILT
    total_questions: int = Field(ge=1)
    template_id: int = Field(ge=1)


class _QuestionStep(_EventData):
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


class MockExamSaved(_EventData):
    """The mock exam was saved with ``questions_saved`` of the template's questions."""

    type: Literal[JobEventType.MOCK_EXAM_SAVED] = JobEventType.MOCK_EXAM_SAVED
    mock_exam_id: int = Field(ge=1)
    questions_saved: int = Field(ge=1)
    questions_total: int = Field(ge=1)
    warnings: int = Field(ge=0)


class RadarScanned(_EventData):
    """The regex pre-filter read ``segments`` segments and kept ``candidates`` windows."""

    type: Literal[JobEventType.RADAR_SCANNED] = JobEventType.RADAR_SCANNED
    segments: int = Field(ge=0)
    candidates: int = Field(ge=0)


class RadarClassified(_EventData):
    """The AI confirmed ``hits`` grounded exam hints among ``candidates`` windows."""

    type: Literal[JobEventType.RADAR_CLASSIFIED] = JobEventType.RADAR_CLASSIFIED
    candidates: int = Field(ge=0)
    hits: int = Field(ge=0)


class ChunkSummarized(_EventData):
    """One chunk of a long lecture was summarized (``index`` counts from 1)."""

    type: Literal[JobEventType.CHUNK_SUMMARIZED] = JobEventType.CHUNK_SUMMARIZED
    index: int = Field(ge=1)
    total: int = Field(ge=1)


class LectureAnalyzed(_EventData):
    """The lecture's summary, radar hits and practice cards were saved."""

    type: Literal[JobEventType.LECTURE_ANALYZED] = JobEventType.LECTURE_ANALYZED
    lecture_id: int = Field(ge=1)
    sections: int = Field(ge=1)
    radar_hits: int = Field(ge=0)
    cards_saved: int = Field(ge=1)


class JobFailed(_EventData):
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
    | ChunkSummarized
    | LectureAnalyzed
    | JobFailed,
    Field(discriminator="type"),
]


def stored_facts(data: _EventData) -> JsonObject:
    """Return the facts stored in ``JobEvent.data``: the event without its type.

    Args:
        data: Typed event data.

    Returns:
        JSON-ready facts; ``None`` values of optional facts are left out.
    """
    return data.model_dump(mode="json", exclude={"type"}, exclude_none=True)
