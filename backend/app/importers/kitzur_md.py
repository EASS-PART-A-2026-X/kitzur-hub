"""Parser for the ``.transcript.md`` file that Kitzur's "Download transcript" button saves.

Shape (see Kitzur ``lib/transcript.js`` toMarkdown):

    # <topic>
    - **תאריך:** <date text>
    - **אורך:** HH:MM:SS
    ---
    **[HH:MM:SS] <name>:** <text>
"""

import re
from datetime import date

from app import messages
from app.importers.common import RawSegment, RawTranscript, TranscriptError
from app.importers.parsing import hms_to_sec, parse_loose_date

# The name keeps its leading spaces (normalize trims it): a separate \s* here would backtrack
# quadratically on a long run of spaces.
BLOCK = re.compile(r"^\*\*\[(?P<ts>[\d:.]+)\](?P<name>[^*]*?):\*\*\s*(?P<text>.*)$")
TITLE = re.compile(r"^#\s+(.+)$")
DATE = re.compile(r"^-\s*\*\*תאריך:\*\*\s*(.+)$")
LENGTH = re.compile(r"^-\s*\*\*אורך:\*\*\s*([\d:]+)\s*$")
KITZUR_DEFAULT_TITLE = "הקלטת שיעור"
# A Markdown horizontal rule between blocks; it is layout, not transcript text.
RULE_LINE = "---"


def _parse_header_line(
    line: str,
    title: str | None,
    held_on: date | None,
    duration: float | None,
) -> tuple[str | None, date | None, float | None]:
    """Update title, date or duration from one markdown header line before the first block."""
    if match := TITLE.match(line):
        title = None if match[1].strip() == KITZUR_DEFAULT_TITLE else match[1]
    elif match := DATE.match(line):
        held_on = parse_loose_date(match[1])
    elif match := LENGTH.match(line):
        duration = hms_to_sec(match[1])
    return title, held_on, duration


def parse(text: str) -> RawTranscript:
    """Parse a Kitzur markdown transcript.

    Lines that do not start a block are treated as continuations of the previous
    block, so hand-edited files with wrapped lines still import. Each block ends
    where the next one starts because the format has no end timestamps.

    Args:
        text: File content.

    Returns:
        Raw transcript with title, date and duration from the header.

    Raises:
        TranscriptError: If no ``**[time] name:**`` block is found.
    """
    title: str | None = None
    held_on: date | None = None
    duration: float | None = None
    segments: list[RawSegment] = []
    # Accumulate continuation lines per block in a list so joining stays linear on large files.
    parts: list[list[str]] = []

    for raw_line in text.splitlines():
        line = raw_line.strip()
        if block := BLOCK.match(line):
            start = hms_to_sec(block["ts"])
            if segments:
                segments[-1].end_sec = max(segments[-1].start_sec, start)
            segments.append(RawSegment(start, start, block["name"], ""))
            parts.append([block["text"]])
        elif segments and line and line != RULE_LINE:
            parts[-1].append(line)
        elif not segments:
            title, held_on, duration = _parse_header_line(line, title, held_on, duration)

    if not segments:
        raise TranscriptError(messages.KITZUR_NO_BLOCKS)

    for segment, lines in zip(segments, parts, strict=True):
        segment.text = " ".join(lines)

    if duration is not None:
        segments[-1].end_sec = max(segments[-1].start_sec, duration)

    return RawTranscript(segments=segments, title=title, held_on=held_on, duration_sec=duration)
