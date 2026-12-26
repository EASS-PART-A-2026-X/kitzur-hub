"""What every job event shares: its type names and the base of its data."""

from enum import StrEnum

from pydantic import BaseModel, ConfigDict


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
