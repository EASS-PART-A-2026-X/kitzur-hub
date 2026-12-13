"""Shared types for every transcript importer.

Pipeline: format parser -> RawTranscript -> merge -> anonymize -> split long text
-> NormalizedTranscript (segments, duration, sha256).
"""

from dataclasses import dataclass, field
from datetime import date

from app.models.lecture import Segment

MAX_TRANSCRIPT_CHARS = 300_000


class TranscriptError(ValueError):
    """The file was read but does not contain a usable transcript (HTTP 422)."""


class UnsupportedFormatError(TranscriptError):
    """The file type is not one of the supported transcript formats (HTTP 415)."""


@dataclass
class RawSegment:
    """One block as found in the file, before anonymization."""

    start_sec: float
    end_sec: float
    name: str | None
    text: str


@dataclass
class RawTranscript:
    """Parser output: optional metadata plus raw blocks in file order."""

    segments: list[RawSegment]
    title: str | None = None
    held_on: date | None = None
    duration_sec: float | None = None


@dataclass
class NormalizedTranscript:
    """Importer output, ready to be stored as a Lecture."""

    title: str | None
    held_on: date | None
    segments: list[Segment] = field(default_factory=list)
    duration_sec: float = 0.0
    sha256: str = ""
