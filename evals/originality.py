"""How much of a text is lifted from a past exam: runs of its words found there verbatim.

Developer note: this counts copied words, not shared phrases as the backend's ``check_no_copy``
does, and has its own limits, so a bug or a loosened limit there cannot hide a copy here.
"""

import re
import unicodedata

WORD = re.compile(r"\w+")
MARK_CATEGORY = "Mn"
# Shorter runs repeat between any two exams of a course ("time and space complexity").
RUN_WORDS = 5
# Shorter texts are standard instructions, which every exam repeats.
MIN_WORDS = 8
# A question may quote a standard instruction, but at least half of its words must be new.
COPIED_SHARE_MAX = 0.5


def _words(text: str) -> list[str]:
    """Return a text's lowercased words without niqqud."""
    plain = (
        c for c in unicodedata.normalize("NFD", text) if unicodedata.category(c) != MARK_CATEGORY
    )
    return WORD.findall("".join(plain).lower())


def _runs(words: list[str]) -> list[tuple[str, ...]]:
    """Return every run of ``RUN_WORDS`` words, by start position."""
    return [tuple(words[i : i + RUN_WORDS]) for i in range(len(words) - RUN_WORDS + 1)]


def copied_share(text: str, source: str) -> float:
    """Return the share of a text's words that lie in a run copied from ``source``.

    Args:
        text: The text to judge.
        source: The text it may be copied from.

    Returns:
        0 (nothing copied) to 1; 0 for a text shorter than ``MIN_WORDS``.
    """
    words = _words(text)
    if len(words) < MIN_WORDS:
        return 0.0
    known = set(_runs(_words(source)))
    copied = {
        position
        for start, run in enumerate(_runs(words))
        if run in known
        for position in range(start, start + RUN_WORDS)
    }
    return len(copied) / len(words)


def is_original(text: str, sources: list[str]) -> bool:
    """Return True when no single source gave more than ``COPIED_SHARE_MAX`` of the text."""
    return all(copied_share(text, source) <= COPIED_SHARE_MAX for source in sources)
