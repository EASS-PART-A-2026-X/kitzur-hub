"""Lecture table, transcript segments and schemas."""

from datetime import date, datetime
from enum import StrEnum
from typing import ClassVar

from kitzur_contracts.enums import SpeakerRole
from kitzur_contracts.limits import LECTURE_TITLE_MAX
from pydantic import FiniteFloat
from sqlalchemy import JSON, Column, Dialect, TypeDecorator, UniqueConstraint
from sqlmodel import Field, SQLModel

from app.models.common import (
    SHA256_HEX_LENGTH,
    STRICT,
    DemoFlag,
    JsonObject,
    UpdateSchema,
    UTCDateTime,
)

# One transcript block; real blocks are far shorter, longer ones are a broken import.
SEGMENT_TEXT_MAX = 5000
# Common browser limit for a URL; a pasted video link is far shorter.
URL_MAX = 2048


class SourceFormat(StrEnum):
    """File format a lecture transcript was imported from."""

    KITZUR_MD = "md"
    ZOOM_JSON = "json"
    VTT = "vtt"
    TEXT = "txt"
    YOUTUBE = "youtube"


class Segment(SQLModel):
    """One transcript block after import: anonymized speaker plus text.

    Times are seconds from the start of the recording, which keeps them sortable
    and lets the frontend build a clickable topic map later.
    """

    model_config = STRICT

    start_sec: FiniteFloat = Field(ge=0)
    end_sec: FiniteFloat = Field(ge=0)
    speaker: SpeakerRole
    text: str = Field(min_length=1, max_length=SEGMENT_TEXT_MAX)


class SegmentList(TypeDecorator[list[Segment]]):
    """A transcript stored as a JSON array and read back as validated ``Segment`` models."""

    impl = JSON
    cache_ok = True

    def process_bind_param(
        self, value: list[Segment] | None, dialect: Dialect
    ) -> list[JsonObject] | None:
        """Dump segments to JSON-ready dicts before writing.

        Args:
            value: Segments to store.
            dialect: Active SQL dialect (unused).

        Returns:
            The JSON array, or None.
        """
        if value is None:
            return None
        return [segment.model_dump(mode="json") for segment in value]

    def process_result_value(
        self, value: list[JsonObject] | None, dialect: Dialect
    ) -> list[Segment] | None:
        """Validate stored JSON back into segments.

        Args:
            value: Stored JSON array.
            dialect: Active SQL dialect (unused).

        Returns:
            The segments, or None.
        """
        if value is None:
            return None
        return [Segment.model_validate(item) for item in value]


class LectureBase(SQLModel):
    """Fields the user can see and edit on a lecture."""

    title: str = Field(min_length=1, max_length=LECTURE_TITLE_MAX)
    held_on: date | None = None


class Lecture(LectureBase, DemoFlag, table=True):
    """An imported lecture transcript.

    ``created_at`` is a timezone-aware UTC timestamp set by the server.
    ``sha256`` is the hash of the normalized transcript text. It is unique per
    course so re-uploading the same recording is detected instead of duplicated.
    """

    __table_args__ = (UniqueConstraint("course_id", "sha256"),)

    id: int | None = Field(default=None, primary_key=True)
    course_id: int = Field(foreign_key="course.id", index=True, ondelete="CASCADE")
    source_format: SourceFormat
    segments: list[Segment] = Field(sa_column=Column(SegmentList, nullable=False))
    duration_sec: FiniteFloat = Field(ge=0)
    sha256: str = Field(min_length=SHA256_HEX_LENGTH, max_length=SHA256_HEX_LENGTH)
    created_at: datetime = Field(sa_type=UTCDateTime)


class LectureUpdate(UpdateSchema):
    """PATCH /lectures/{id} body. The transcript itself is immutable."""

    NOT_NULL: ClassVar[frozenset[str]] = frozenset({"title"})

    title: str | None = Field(default=None, min_length=1, max_length=LECTURE_TITLE_MAX)
    held_on: date | None = None


class LectureLinkImport(SQLModel):
    """POST /courses/{id}/lectures/import-link body: a link to a lecture video."""

    model_config = STRICT

    url: str = Field(min_length=1, max_length=URL_MAX)


class LecturePublic(LectureBase):
    """Lecture in list responses: metadata only, no transcript."""

    id: int
    course_id: int
    source_format: SourceFormat
    duration_sec: FiniteFloat
    segment_count: int
    analyzed: bool
    created_at: datetime


class LectureDetail(LecturePublic):
    """Lecture in single-item responses: metadata plus the transcript."""

    segments: list[Segment]
