"""Turn a real lecture transcript into an anonymized Kitzur markdown file.

Usage (from backend/):
    uv run python -m scripts.anonymize_transcript IN OUT --names-file ../private/names.txt \
        [--title "..."] [--held-on YYYY-MM-DD] [--keep-words כבר]

Steps:
    1. Import IN with the app's own pipeline (whitelist, merge, speaker roles).
    2. Redact e-mail addresses and Israeli phone numbers, then every speaker name and every
       name in --names-file, from the title and the text, including attached Hebrew
       prefixes (לאורי, ואורי, כשלאורי). Every word in --keep-words is left alone: a prefix
       joins a short name into an ordinary word (כ+בר = כבר).
    3. Stop without writing if a name or contact detail is still anywhere in the result.
    4. Write OUT in Kitzur's .transcript.md format, which the importer reads back. The header
       date is --held-on (none without it), and the length is the last timestamp.

The tool knows names and contact details only: read the result before committing it.

A file this script wrote can be cleaned again: add the missed names to the names file and pass
the same path as IN and OUT. Only the redacted words change (and the date, when --held-on is
given), its blocks are not merged again.

The names file is personal data: keep it under private/ (gitignored). One name per line; a full
name also redacts each of its words. Lines starting with # are comments.
"""

import argparse
import re
import sys
from collections.abc import Set
from datetime import date
from pathlib import Path

from kitzur_contracts.speakers import SPEAKER_LABELS

from app.importers import PARSERS, import_transcript
from app.importers.common import NormalizedTranscript, RawTranscript
from app.importers.parsing import clean
from app.models.lecture import SourceFormat
from app.text_normalize import DOUBLE_QUOTES, NIQQUD, SINGLE_QUOTES, normalize_marks

TITLE_LINE = re.compile(r"^# .*$", re.MULTILINE)
DATE_LINE = re.compile(r"^- \*\*תאריך:\*\* .*$", re.MULTILINE)
DATE_TEXT = "- **תאריך:** {held_on}"
NO_DATE = "-"
NO_WORDS: Set[str] = frozenset()
REDACTED = "[שם]"
REDACTED_EMAIL = "[email]"
REDACTED_PHONE = "[phone]"
EMAIL = re.compile(r"[\w.+-]+@[\w-]+\.[\w.]+")

# Up to three separators, for "050 - 123"; never a line break, which could join two blocks.
PHONE_GAP = r"(?:[-\u2010-\u2015\u05be./()]|[^\S\n]){0,3}"
# The last seven digits, in the groups people write. Digits listed one by one ("0 3 5 1 ...",
# common in an algorithms lecture) are not a phone number.
PHONE_GROUPS = ((7,), (3, 4), (4, 3), (3, 2, 2), (2, 2, 3), (2, 3, 2))
PHONE_BODY = "|".join(
    PHONE_GAP.join(rf"\d{{{size}}}" for size in groups) for groups in PHONE_GROUPS
)
PHONE = re.compile(
    rf"(?<!\d)(?:(?:\+|00)?972{PHONE_GAP}0?{PHONE_GAP}|0)[2-9]\d?{PHONE_GAP}(?:{PHONE_BODY})(?!\d)"
)

HEBREW_PREFIXES = "והבלמשכ"
# Enough for stacks such as "וכשלאורי".
MAX_PREFIXES = 4
NAME_SEPARATORS = re.compile(r"[\s_()\[\]{},;:|]+")
NAME_JOINERS = re.compile(r"[\s\-\u05be]+")
NAME_EDGES = "\"'.-"
# Words that show up in a speaker's name but name nobody: the role labels of an anonymized file,
# this script's own placeholders, and "של" from device names ("האייפון של אורי").
NOT_NAMES = frozenset(
    {word for label in SPEAKER_LABELS.values() for word in (label, *label.split())}
    | {placeholder.strip("[]") for placeholder in (REDACTED, REDACTED_EMAIL, REDACTED_PHONE)}
    | {"סטודנט", "סטודנטית", "של"}
)


def name_words(name: str) -> set[str]:
    """Split a full name into everything that must be redacted for it.

    Args:
        name: A speaker name, or one line of the names file.

    Returns:
        The full name and its words of two or more characters, without role words and numbers.
    """
    full = clean(normalize_marks(name))
    words = {word.strip(NAME_EDGES) for word in NAME_SEPARATORS.split(full)}
    found = {full} | {word for word in words if len(word) > 1}
    return {name for name in found if name and name.lower() not in NOT_NAMES and not name.isdigit()}


def read_names(path: Path) -> set[str]:
    """Read the names file, one name per line, skipping blank lines and # comments."""
    lines = (line.strip() for line in path.read_text(encoding="utf-8-sig").splitlines())
    return {word for line in lines if not line.startswith("#") for word in name_words(line)}


def _spellings(name: str) -> str:
    """Build a regex for one name with any quote style, niqqud, and space or hyphen."""
    quotes = {"'": f"(?:'|{SINGLE_QUOTES.pattern})", '"': f'(?:"|{DOUBLE_QUOTES.pattern})'}
    return NAME_JOINERS.pattern.join(
        "".join(f"{quotes.get(char, re.escape(char))}{NIQQUD.pattern}*" for char in part)
        for part in NAME_JOINERS.split(name)
    )


def name_pattern(names: set[str]) -> re.Pattern[str]:
    """Build one regex matching any name as a whole word.

    Developer note: Hebrew attaches prepositions and conjunctions to the next
    word, and stacks them (כש+ל+אורי = כשלאורי), so a few prefix letters are allowed
    before a name. Longest names go first so a "Dana K" style pair is not split.

    Args:
        names: Names to match.

    Returns:
        A compiled, case-insensitive pattern; it matches nothing when there are no names.
    """
    if not names:
        return re.compile(r"(?!)")
    alternatives = "|".join(_spellings(n) for n in sorted(names, key=len, reverse=True))
    prefixes = f"(?:[{HEBREW_PREFIXES}]{NIQQUD.pattern}*){{0,{MAX_PREFIXES}}}"
    return re.compile(rf"(?<![^\W_]){prefixes}(?:{alternatives})(?![^\W_])", re.IGNORECASE)


def is_kept(match: re.Match[str], keep_words: Set[str]) -> bool:
    """Tell whether a match is, prefix included, an ordinary word a person listed."""
    return normalize_marks(match.group()) in keep_words


def redact(
    document: str, names: re.Pattern[str], keep_words: Set[str] = NO_WORDS
) -> tuple[str, int, int]:
    """Replace contact details and names with placeholders.

    Developer note: contact details go first, because redacting a name inside an address
    ("dana@example.com") would leave the rest of the address behind.

    Args:
        document: The whole output file, header included.
        names: Pattern from ``name_pattern``.
        keep_words: Whole words that are not names, prefix included.

    Returns:
        The redacted document, the number of names and the number of contact details.
    """
    document, emails = EMAIL.subn(REDACTED_EMAIL, document)
    document, phones = PHONE.subn(REDACTED_PHONE, document)
    hits = sum(not is_kept(match, keep_words) for match in names.finditer(document))
    document = names.sub(
        lambda match: match.group() if is_kept(match, keep_words) else REDACTED, document
    )
    return document, hits, emails + phones


def count_leaks(document: str, names: re.Pattern[str], keep_words: Set[str] = NO_WORDS) -> int:
    """Count names and contact details left in a document, also ones wrapped over two lines."""
    flat = clean(normalize_marks(document))
    name_leaks = sum(not is_kept(match, keep_words) for match in names.finditer(flat))
    return name_leaks + sum(len(pattern.findall(flat)) for pattern in (EMAIL, PHONE))


def to_hms(seconds: float) -> str:
    """Format seconds as HH:MM:SS.

    Args:
        seconds: Non-negative number of seconds.

    Returns:
        The formatted time.
    """
    total = int(seconds)
    return f"{total // 3600:02d}:{total % 3600 // 60:02d}:{total % 60:02d}"


def render(transcript: NormalizedTranscript) -> str:
    """Write a transcript in Kitzur's .transcript.md format, not redacted yet.

    Developer note: the source's date and length would help trace the recording, so the header has
    no date and shows the last timestamp as the length.
    """
    header = [
        f"# {transcript.title}",
        "",
        DATE_TEXT.format(held_on=NO_DATE),
        f"- **אורך:** {to_hms(transcript.segments[-1].start_sec)}",
        "",
        "---",
        "",
    ]
    lines = [
        f"**[{to_hms(seg.start_sec)}] {SPEAKER_LABELS[seg.speaker]}:** {seg.text}"
        for seg in transcript.segments
    ]
    return "\n".join(header) + "\n\n".join(lines) + "\n"


def is_own_output(source_format: SourceFormat, raw: RawTranscript) -> bool:
    """Tell whether a file is already anonymized: Kitzur markdown whose speakers are all roles."""
    labels = set(SPEAKER_LABELS.values())
    return source_format is SourceFormat.KITZUR_MD and all(
        clean(seg.name or "") in labels for seg in raw.segments
    )


def main() -> None:
    """Anonymize one transcript and report how much was redacted."""
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("source", type=Path)
    parser.add_argument("target", type=Path)
    parser.add_argument("--names-file", type=Path, required=True)
    parser.add_argument("--title")
    parser.add_argument("--held-on", type=date.fromisoformat)
    parser.add_argument("--keep-words", nargs="*", default=[])
    args = parser.parse_args()

    data = args.source.read_bytes()
    text = data.decode("utf-8-sig")
    source_format, parse = PARSERS[args.source.suffix.lower()]
    raw = parse(text)
    names = read_names(args.names_file)
    names |= {word for seg in raw.segments for word in name_words(seg.name or "")}

    if is_own_output(source_format, raw):
        document = text
    else:
        document = render(import_transcript(args.source.name, data)[1])
    if args.title:
        document = TITLE_LINE.sub(lambda _: f"# {clean(args.title)}", document, count=1)

    if args.held_on:
        date_line = DATE_TEXT.format(held_on=args.held_on.isoformat())
        document = DATE_LINE.sub(date_line, document, count=1)

    pattern = name_pattern(names)
    keep_words = {normalize_marks(word) for word in args.keep_words}
    document, name_hits, contact_hits = redact(document, pattern, keep_words)
    if leaks := count_leaks(document, pattern, keep_words):
        sys.exit(f"names or contact details still present after redaction: {leaks}")

    args.target.write_bytes(document.encode("utf-8"))
    print(
        f"{args.target.name}: {len(raw.segments)} source blocks, {name_hits} names and "
        f"{contact_hits} contact details redacted"
    )


if __name__ == "__main__":
    main()
