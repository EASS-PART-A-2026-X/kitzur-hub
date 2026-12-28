"""Small parsers the format importers share: text cleanup, timestamps and loose dates."""

import math
import re
from datetime import date

from app import messages
from app.importers.common import TranscriptError

# A timestamp is MM:SS or HH:MM:SS; each part counts 60 of the next one.
TIMESTAMP_PARTS = (2, 3)
SEXAGESIMAL_BASE = 60
# Longest plausible lecture recording (24 hours): rejects bogus huge timestamps before storage.
MAX_TIMESTAMP_SECONDS = 86_400.0

HEBREW_MONTHS = {
    "ינואר": 1, "פברואר": 2, "מרץ": 3, "מרס": 3, "אפריל": 4, "מאי": 5, "יוני": 6,
    "יולי": 7, "אוגוסט": 8, "ספטמבר": 9, "אוקטובר": 10, "נובמבר": 11, "דצמבר": 12,
}  # fmt: skip


ENGLISH_MONTHS = {
    m: i
    for i, m in enumerate(
        ("jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"), 1
    )
}


def clean(text: str) -> str:
    """Collapse whitespace runs to single spaces and trim.

    Args:
        text: Any text.

    Returns:
        The cleaned text.
    """
    return re.sub(r"\s+", " ", text).strip()


def hms_to_sec(value: str) -> float:
    """Convert ``HH:MM:SS(.fff)`` or ``MM:SS(.fff)`` to seconds.

    Args:
        value: Timestamp string; a comma is accepted as the decimal separator.

    Returns:
        Seconds as a float.

    Raises:
        TranscriptError: If the value is not a timestamp.
    """
    parts = value.strip().replace(",", ".").split(":")
    try:
        numbers = [float(p) for p in parts]
    except ValueError:
        raise TranscriptError(messages.INVALID_TIMESTAMP.format(value=value)) from None

    if len(numbers) not in TIMESTAMP_PARTS or any(n < 0 for n in numbers):
        raise TranscriptError(messages.INVALID_TIMESTAMP.format(value=value))
    seconds = 0.0
    for number in numbers:
        seconds = seconds * SEXAGESIMAL_BASE + number
    # float() also reads "nan", "inf" and numbers too long to fit, none of which can be stored.
    if not math.isfinite(seconds) or seconds > MAX_TIMESTAMP_SECONDS:
        raise TranscriptError(messages.INVALID_TIMESTAMP.format(value=value))
    return seconds


def parse_loose_date(value: str | None) -> date | None:
    """Best-effort date parsing for recording metadata.

    Accepts ISO dates (``2026-10-19``, optionally followed by a time) and Zoom's
    display forms in Hebrew (``19 באוקטובר 2026``) and English
    (``Oct 19, 2026 06:01 PM``). Anything else returns None and the user can set
    the date later with PATCH.

    Args:
        value: Raw date text, possibly None.

    Returns:
        The date, or None if it cannot be read.
    """
    if not value:
        return None
    if iso := re.match(r"(\d{4})-(\d{2})-(\d{2})", value.strip()):
        try:
            return date(*map(int, iso.groups()))
        except ValueError:
            return None

    if heb := re.search(r"(\d{1,2})\s+ב?(\S+)\s+(\d{4})", value):
        month = HEBREW_MONTHS.get(heb.group(2))
        if month:
            try:
                return date(int(heb.group(3)), month, int(heb.group(1)))
            except ValueError:
                return None

    if eng := re.match(r"([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})", value.strip()):
        month = ENGLISH_MONTHS.get(eng.group(1).lower())
        if month:
            try:
                return date(int(eng.group(3)), month, int(eng.group(2)))
            except ValueError:
                return None

    return None
