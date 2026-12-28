"""Lecture analysis tables and schemas: a lecture's Kitzur summary and its exam-hint radar."""

from datetime import datetime

from kitzur_contracts.enums import RadarSignalKind, SpeakerRole
from kitzur_contracts.lecture_analysis import RadarTopicHint
from kitzur_contracts.lecture_summary import (
    ClassQuestion,
    GlossaryTerm,
    LecturerNoteGroup,
    SelfCheckItem,
    SummarySection,
)
from kitzur_contracts.limits import GROUNDING_QUOTE_MAX, RADAR_REASON_MAX, TOPIC_MAX
from pydantic import FiniteFloat, TypeAdapter
from sqlalchemy import Column, Text
from sqlmodel import AutoString, Field, SQLModel

from app.models.common import TypedJson, UTCDateTime
from app.models.task import TaskPublic

SUMMARY_SECTIONS = TypeAdapter(list[SummarySection])
GLOSSARY = TypeAdapter(list[GlossaryTerm])
ADMIN = TypeAdapter(list[str])
CLASS_QA = TypeAdapter(list[ClassQuestion])
LECTURER_NOTES = TypeAdapter(list[LecturerNoteGroup])
SELF_CHECK = TypeAdapter(list[SelfCheckItem])
# Longest RadarSignalKind value plus room to grow without a migration.
SIGNAL_KIND_LENGTH = 40


class LectureSummary(SQLModel, table=True):
    """The latest summary of one lecture: an overview, timestamped sections and a glossary."""

    __tablename__ = "lecture_summary"

    id: int | None = Field(default=None, primary_key=True)
    lecture_id: int = Field(foreign_key="lecture.id", unique=True, index=True, ondelete="CASCADE")
    overview: str = Field(sa_column=Column(Text, nullable=False))
    sections: list[SummarySection] = Field(
        sa_column=Column(TypedJson(SUMMARY_SECTIONS), nullable=False)
    )
    glossary: list[GlossaryTerm] = Field(
        default_factory=list, sa_column=Column(TypedJson(GLOSSARY), nullable=False)
    )
    admin: list[str] = Field(
        default_factory=list, sa_column=Column(TypedJson(ADMIN), nullable=False)
    )
    class_qa: list[ClassQuestion] = Field(
        default_factory=list, sa_column=Column(TypedJson(CLASS_QA), nullable=False)
    )
    lecturer_notes: list[LecturerNoteGroup] = Field(
        default_factory=list, sa_column=Column(TypedJson(LECTURER_NOTES), nullable=False)
    )
    self_check: list[SelfCheckItem] = Field(
        default_factory=list, sa_column=Column(TypedJson(SELF_CHECK), nullable=False)
    )
    updated_at: datetime = Field(sa_type=UTCDateTime)


class RadarHitBase(SQLModel):
    """Fields of one exam-hint moment that both the table and its API views share."""

    lecture_id: int
    segment_index: int = Field(ge=0)
    start_sec: FiniteFloat = Field(ge=0)
    quote: str = Field(max_length=GROUNDING_QUOTE_MAX)
    topic: str = Field(max_length=TOPIC_MAX)
    reason: str = Field(max_length=RADAR_REASON_MAX)
    signal_kind: RadarSignalKind = Field(sa_type=AutoString(length=SIGNAL_KIND_LENGTH))


class RadarHit(RadarHitBase, table=True):
    """One confirmed "this will be on the exam" moment, quoted from its transcript segment."""

    __tablename__ = "radar_hit"

    id: int | None = Field(default=None, primary_key=True)
    course_id: int = Field(foreign_key="course.id", index=True, ondelete="CASCADE")
    lecture_id: int = Field(foreign_key="lecture.id", index=True, ondelete="CASCADE")
    created_at: datetime = Field(sa_type=UTCDateTime)


class LectureSummaryPublic(SQLModel):
    """A lecture summary as returned by the API."""

    overview: str
    sections: list[SummarySection]
    glossary: list[GlossaryTerm]
    admin: list[str]
    class_qa: list[ClassQuestion]
    lecturer_notes: list[LecturerNoteGroup]
    self_check: list[SelfCheckItem]
    updated_at: datetime


class RadarHitPublic(RadarHitBase):
    """A radar hit of one lecture, with its display timestamp."""

    id: int
    timestamp: str


class LectureAnalysisPublic(SQLModel):
    """GET /lectures/{id}/analysis: what the last analysis saved and whether one is running."""

    lecture_id: int
    analyzed: bool
    summary: LectureSummaryPublic | None
    radar_hits: list[RadarHitPublic]
    tasks: list[TaskPublic] = Field(default_factory=list)
    active_job_id: int | None


class CourseRadarHitPublic(RadarHitPublic):
    """A radar hit in the course-wide rollup, with its lecture's name and who said the quote."""

    lecture_title: str
    speaker: SpeakerRole


class CourseRadarPublic(SQLModel):
    """GET /courses/{id}/radar: every radar hit of the course and its topic weights."""

    hits: list[CourseRadarHitPublic]
    topic_weights: list[RadarTopicHint]
