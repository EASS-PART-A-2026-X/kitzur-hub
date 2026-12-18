"""Typed job event models specific to the lecture analysis pipeline."""

from enum import StrEnum
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field

# Where a moment sits in the lecture, from 0 (start) to 1 (end); the loader draws it as a tick.
Mark = Annotated[float, Field(ge=0, le=1, allow_inf_nan=False)]
Seconds = Annotated[float, Field(ge=0, allow_inf_nan=False)]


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
    SUMMARY_PLAN_BUILT = "summary_plan_built"
    CHUNK_STARTED = "chunk_started"
    CHUNK_SUMMARIZED = "chunk_summarized"
    SUMMARY_WRITTEN = "summary_written"
    CARDS_WRITTEN = "cards_written"
    TASKS_EXTRACTED = "tasks_extracted"
    LECTURE_ANALYZED = "lecture_analyzed"
    PRACTICE_GENERATED = "practice_generated"
    FAILED = "failed"


class EventDataBase(BaseModel):
    """Base of every event's data: unknown facts are rejected."""

    model_config = ConfigDict(extra="forbid")


class RadarScanned(EventDataBase):
    """The regex pre-filter read ``segments`` segments and kept ``candidates`` windows."""

    type: Literal[JobEventType.RADAR_SCANNED] = JobEventType.RADAR_SCANNED
    segments: int = Field(ge=0)
    candidates: int = Field(ge=0)
    candidate_marks: list[Mark] = Field(default_factory=list)


class RadarClassified(EventDataBase):
    """The AI confirmed ``hits`` grounded exam hints among ``candidates`` windows."""

    type: Literal[JobEventType.RADAR_CLASSIFIED] = JobEventType.RADAR_CLASSIFIED
    candidates: int = Field(ge=0)
    hits: int = Field(ge=0)
    hit_marks: list[Mark] = Field(default_factory=list)


class SummaryPlanBuilt(EventDataBase):
    """The summary pipeline split ``segments`` segments into ``total_chunks`` chunks.

    ``chunk_starts`` holds each chunk's start in seconds, so the loader can label its vessels.
    """

    type: Literal[JobEventType.SUMMARY_PLAN_BUILT] = JobEventType.SUMMARY_PLAN_BUILT
    total_chunks: int = Field(ge=1)
    segments: int = Field(ge=1)
    chunk_starts: list[Seconds] = Field(default_factory=list)


class ChunkStarted(EventDataBase):
    """The AI began summarizing one chunk of a lecture (``index`` counts from 1)."""

    type: Literal[JobEventType.CHUNK_STARTED] = JobEventType.CHUNK_STARTED
    index: int = Field(ge=1)
    total: int = Field(ge=1)


class ChunkSummarized(EventDataBase):
    """One chunk of a lecture was summarized (``index`` counts from 1)."""

    type: Literal[JobEventType.CHUNK_SUMMARIZED] = JobEventType.CHUNK_SUMMARIZED
    index: int = Field(ge=1)
    total: int = Field(ge=1)


class SummaryWritten(EventDataBase):
    """The overview was written over ``sections`` sections, with ``terms`` glossary terms."""

    type: Literal[JobEventType.SUMMARY_WRITTEN] = JobEventType.SUMMARY_WRITTEN
    sections: int = Field(ge=1)
    terms: int = Field(ge=0)


class CardsWritten(EventDataBase):
    """``cards`` grounded practice cards were written."""

    type: Literal[JobEventType.CARDS_WRITTEN] = JobEventType.CARDS_WRITTEN
    cards: int = Field(ge=1)


class TasksExtracted(EventDataBase):
    """The task extraction step scanned ``candidates`` windows and grounded ``tasks`` tasks."""

    type: Literal[JobEventType.TASKS_EXTRACTED] = JobEventType.TASKS_EXTRACTED
    candidates: int = Field(ge=0)
    tasks: int = Field(ge=0)


class LectureAnalyzed(EventDataBase):
    """The lecture's summary, radar hits, flashcards and tasks were saved."""

    type: Literal[JobEventType.LECTURE_ANALYZED] = JobEventType.LECTURE_ANALYZED
    lecture_id: int = Field(ge=1)
    sections: int = Field(ge=1)
    radar_hits: int = Field(ge=0)
    cards_saved: int = Field(default=0, ge=0)
    tasks_saved: int = Field(default=0, ge=0)


class PracticeGenerated(EventDataBase):
    """``cards_saved`` practice questions made on demand were saved for the lecture."""

    type: Literal[JobEventType.PRACTICE_GENERATED] = JobEventType.PRACTICE_GENERATED
    lecture_id: int = Field(ge=1)
    cards_saved: int = Field(ge=1)
