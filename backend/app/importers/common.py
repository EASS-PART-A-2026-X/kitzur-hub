"""Shared types for every transcript importer.

Pipeline: format parser -> RawTranscript -> merge -> anonymize -> split long text
-> NormalizedTranscript (segments, duration, sha256).
"""

from dataclasses import dataclass, field
from datetime import date
from enum import StrEnum

from app import messages
from app.models.lecture import Segment

MAX_TRANSCRIPT_CHARS = 300_000


class TranscriptError(ValueError):
    """The file was read but does not contain a usable transcript (HTTP 422)."""


class UnsupportedFormatError(TranscriptError):
    """The file type is not one of the supported transcript formats (HTTP 415)."""


class LinkImportReason(StrEnum):
    """Why a lecture could not be imported from a link; the frontend shows one message each."""

    INVALID_LINK = "invalid_link"
    VIDEO_UNAVAILABLE = "video_unavailable"
    NO_CAPTIONS = "no_captions"
    BLOCKED = "blocked"
    FETCH_FAILED = "fetch_failed"


LINK_MESSAGES = {
    LinkImportReason.INVALID_LINK: messages.LINK_INVALID,
    LinkImportReason.VIDEO_UNAVAILABLE: messages.LINK_VIDEO_UNAVAILABLE,
    LinkImportReason.NO_CAPTIONS: messages.LINK_NO_CAPTIONS,
    LinkImportReason.BLOCKED: messages.LINK_BLOCKED,
    LinkImportReason.FETCH_FAILED: messages.LINK_FETCH_FAILED,
}


class LinkImportError(TranscriptError):
    """A link could not be turned into a transcript, with the reason to show the user."""

    def __init__(self, reason: LinkImportReason) -> None:
        """Keep the reason next to its English message.

        Args:
            reason: Stable identifier the frontend translates.
        """
        super().__init__(LINK_MESSAGES[reason])
        self.reason = reason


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
