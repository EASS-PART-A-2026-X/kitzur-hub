"""Transcript importers: detect the format, parse it, normalize the result."""

from datetime import UTC, datetime
from pathlib import PurePath

from kitzur_contracts.limits import LECTURE_TITLE_MAX

from app import messages
from app.importers import kitzur_md, txt, vtt, zoom_json
from app.importers.common import NormalizedTranscript, TranscriptError, UnsupportedFormatError
from app.importers.normalize import normalize
from app.importers.parsing import clean
from app.models.lecture import Lecture, SourceFormat

PARSERS = {
    ".md": (SourceFormat.KITZUR_MD, kitzur_md.parse),
    ".json": (SourceFormat.ZOOM_JSON, zoom_json.parse),
    ".vtt": (SourceFormat.VTT, vtt.parse),
    ".txt": (SourceFormat.TEXT, txt.parse),
}
# Kitzur and Zoom put this before the extension ("name.transcript.md"); it is not part of a title.
TRANSCRIPT_SUFFIX = ".transcript"
UNTITLED = "שיעור ללא שם"

__all__ = [
    "TranscriptError",
    "UnsupportedFormatError",
    "build_lecture",
    "import_transcript",
    "to_lecture",
]


def import_transcript(filename: str, data: bytes) -> tuple[SourceFormat, NormalizedTranscript]:
    """Detect the format from the file extension, then parse and normalize.

    Args:
        filename: Uploaded file name, used for the extension and as a fallback title.
        data: Raw file bytes.

    Returns:
        The detected format and the normalized transcript.

    Raises:
        UnsupportedFormatError: For an extension other than .md, .json, .vtt or .txt.
        TranscriptError: If the file is not UTF-8 or holds no usable transcript.
    """
    path = PurePath(filename or "")
    entry = PARSERS.get(path.suffix.lower())
    if entry is None:
        raise UnsupportedFormatError(messages.TRANSCRIPT_FORMATS)
    try:
        text = data.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise TranscriptError(messages.NOT_UTF8) from None

    source_format, parse = entry
    result = normalize(parse(text))
    if result.title is None:
        result.title = (
            clean(path.stem.removesuffix(TRANSCRIPT_SUFFIX))[:LECTURE_TITLE_MAX] or UNTITLED
        )

    return source_format, result


def build_lecture(course_id: int, filename: str, data: bytes) -> Lecture:
    """Import a file and wrap the result in an unsaved Lecture row.

    Used by the upload endpoint and by the demo seed, so both store lectures
    the same way.

    Args:
        course_id: Parent course.
        filename: File name (selects the parser).
        data: Raw file bytes.

    Returns:
        A Lecture ready to be added to a session.

    Raises:
        UnsupportedFormatError: Unknown extension.
        TranscriptError: Unusable content.
    """
    source_format, transcript = import_transcript(filename, data)
    return to_lecture(course_id, source_format, transcript)


def to_lecture(
    course_id: int, source_format: SourceFormat, transcript: NormalizedTranscript
) -> Lecture:
    """Wrap a normalized transcript in an unsaved Lecture row.

    Args:
        course_id: Parent course.
        source_format: Where the transcript came from.
        transcript: Importer output.

    Returns:
        A Lecture ready to be added to a session.
    """
    return Lecture(
        course_id=course_id,
        title=transcript.title,
        held_on=transcript.held_on,
        source_format=source_format,
        segments=transcript.segments,
        duration_sec=transcript.duration_sec,
        sha256=transcript.sha256,
        created_at=datetime.now(UTC),
    )
