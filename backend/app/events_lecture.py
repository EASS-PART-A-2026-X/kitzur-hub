"""Typed job event models specific to the lecture analysis pipeline."""

from typing import Annotated, Literal

from pydantic import Field

from app.events_base import EventDataBase, JobEventType

# Where a moment sits in the lecture, from 0 (start) to 1 (end); the loader draws it as a tick.
Mark = Annotated[float, Field(ge=0, le=1, allow_inf_nan=False)]
Seconds = Annotated[float, Field(ge=0, allow_inf_nan=False)]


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


class TasksExtracted(EventDataBase):
    """The task extraction step scanned ``candidates`` segments and grounded ``tasks`` tasks."""

    type: Literal[JobEventType.TASKS_EXTRACTED] = JobEventType.TASKS_EXTRACTED
    candidates: int = Field(ge=0)
    tasks: int = Field(ge=0)


class LectureAnalyzed(EventDataBase):
    """The lecture's summary, radar hits and tasks were saved."""

    type: Literal[JobEventType.LECTURE_ANALYZED] = JobEventType.LECTURE_ANALYZED
    lecture_id: int = Field(ge=1)
    sections: int = Field(ge=1)
    radar_hits: int = Field(ge=0)
    # Analyses run before practice moved on demand stored a count; new ones leave it at zero.
    cards_saved: int = Field(default=0, ge=0)
    tasks_saved: int = Field(default=0, ge=0)
