"""What a transcript's file name says about the lecture, for files that carry no metadata."""

import re
from collections.abc import Callable
from datetime import UTC, date, datetime

from kitzur_contracts.limits import LECTURE_TITLE_MAX

from app.importers.parsing import clean
from app.local_time import LOCAL_TZ

# Kitzur and Zoom put this before the extension ("name.transcript.md"); it is not part of a title.
TRANSCRIPT_SUFFIX = ".transcript"
UNTITLED = "שיעור ללא שם"
RECORDED_TITLE = "הרצאה {day}.{month}.{year}"

# Zoom starts a recording's name with its start in UTC; the second pattern is a name that is
# all Zoom's own (a video size and the kind of text may follow), with nothing a person added.
ZOOM_START = re.compile(r"GMT(\d{8}-\d{6})", re.IGNORECASE)
ZOOM_AUTOMATIC_NAME = re.compile(
    r"GMT\d{8}-\d{6}_Recording(?:_\d+x\d+)?(?:\.(?:transcript|cc))?", re.IGNORECASE
)
ZOOM_TIME_FORMAT = "%Y%m%d-%H%M%S"
# A date the student wrote in the name, year first or day first, not inside a longer number.
YEAR_FIRST = re.compile(r"(?<!\d)(20\d{2})([-_.]?)(\d{2})\2(\d{2})(?!\d)")
DAY_FIRST = re.compile(r"(?<!\d)(\d{1,2})([-_.])(\d{1,2})\2(20\d{2})(?!\d)")


def _real_date(year: str, month: str, day: str) -> date | None:
    """Build a date, or None when no calendar has it."""
    try:
        return date(int(year), int(month), int(day))
    except ValueError:
        return None


def _written_date(stem: str) -> date | None:
    """Read a date written in a file name, year first (``2026-11-01``) or day first."""
    readers: tuple[tuple[re.Pattern[str], Callable[[re.Match[str]], date | None]], ...] = (
        (YEAR_FIRST, lambda found: _real_date(found[1], found[3], found[4])),
        (DAY_FIRST, lambda found: _real_date(found[4], found[3], found[1])),
    )
    for pattern, read in readers:
        if (found := pattern.search(stem)) and (day := read(found)):
            return day
    return None


def _zoom_start(stem: str) -> date | None:
    """Read the Israel date a Zoom recording started on from Zoom's own file name."""
    found = ZOOM_START.match(stem)
    if found is None:
        return None
    try:
        start = datetime.strptime(found[1], ZOOM_TIME_FORMAT).replace(tzinfo=UTC)
    except ValueError:
        return None
    return start.astimezone(LOCAL_TZ).date()


def describe_filename(stem: str) -> tuple[str, date | None]:
    """Derive a lecture's title and date from its file name.

    Developer note: Zoom's automatic name tells the student nothing, so the lecture is named
    after its date instead; any other name was chosen by someone and stays the title.

    Args:
        stem: File name without its extension.

    Returns:
        The title, and the date when the name holds one.
    """
    recorded = _zoom_start(stem)
    if recorded and ZOOM_AUTOMATIC_NAME.fullmatch(stem):
        title = RECORDED_TITLE.format(day=recorded.day, month=recorded.month, year=recorded.year)
        return title, recorded
    title = clean(stem.removesuffix(TRANSCRIPT_SUFFIX))[:LECTURE_TITLE_MAX] or UNTITLED
    return title, recorded or _written_date(stem)
