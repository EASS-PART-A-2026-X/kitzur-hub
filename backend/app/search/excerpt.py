"""Cutting a readable excerpt around the best match in a segment."""

import re

from app.search.rank import TRIGRAM_MIN, token_pattern
from app.text_normalize import normalize_marks

WINDOW_BEFORE = 400


WINDOW_AFTER = 500


# Occurrences of one token considered as window centers; enough for any real segment.
MAX_CENTERS = 50


ELLIPSIS = "..."
SECONDS_PER_MINUTE = 60
SECONDS_PER_HOUR = 60 * SECONDS_PER_MINUTE


def format_time(seconds: float) -> str:
    """Format seconds from the start of a recording as a compact timestamp.

    Args:
        seconds: Offset in seconds.

    Returns:
        ``MM:SS``, or ``H:MM:SS`` from one hour on.
    """
    total = int(seconds)
    hours, rest = divmod(total, SECONDS_PER_HOUR)
    minutes, secs = divmod(rest, SECONDS_PER_MINUTE)
    return f"{hours}:{minutes:02d}:{secs:02d}" if hours else f"{minutes:02d}:{secs:02d}"


def _occurrences(text_: str, tokens: list[str]) -> dict[str, list[int]]:
    """Find where each query word occurs in a segment, as positions in its original text.

    Developer note: words match as in ranking, or "AI" would center on "container". A longer
    word with no whole-word match falls back to a substring, as the trigram index found it.
    Matching runs on the normalized text, which may be shorter, so positions are mapped back.
    """
    normalized = normalize_marks(text_)
    offsets = [i for i, char in enumerate(text_) if normalize_marks(char)]
    found: dict[str, list[int]] = {}
    for token in tokens:
        matches = list(token_pattern(token).finditer(normalized))
        if not matches and len(token) >= TRIGRAM_MIN:
            matches = list(re.finditer(re.escape(token), normalized, re.IGNORECASE))
        found[token] = [offsets[match.start()] for match in matches[:MAX_CENTERS]]
    return found


def _best_center(text_: str, tokens: list[str], weights: dict[str, float]) -> int:
    """Pick the match position whose window holds the most informative query words.

    Developer note: centering on the first match of any word let filler such as "המרצה"
    near the start push the real topic out of the excerpt. Each candidate window scores
    the summed weight of the distinct words it contains; the earliest best one wins.

    Args:
        text_: Segment text.
        tokens: Query words.
        weights: Weight per word; rarer words weigh more.

    Returns:
        The chosen center position, or 0 when no word occurs.
    """
    occurrences = _occurrences(text_, tokens)
    best, best_score = 0, 0.0
    for center in sorted(p for positions in occurrences.values() for p in positions):
        low, high = center - WINDOW_BEFORE, center + WINDOW_AFTER
        score = sum(
            weights.get(t, 1.0)
            for t, positions in occurrences.items()
            if any(low <= p < high for p in positions)
        )
        if score > best_score:
            best, best_score = center, score
    return best


def window(
    text_: str, tokens: list[str], threshold: int, weights: dict[str, float] | None = None
) -> str:
    """Cut a long segment down to the part with the most informative query words.

    Args:
        text_: Segment text.
        tokens: Query words.
        threshold: Texts up to this length are returned whole.
        weights: Weight per word (see ``token_weights``); by default every word counts 1.

    Returns:
        The text, or a word-aligned slice around the match with ``...`` where trimmed.
    """
    if len(text_) <= threshold:
        return text_
    pos = _best_center(text_, tokens, weights or {})
    start = max(0, pos - WINDOW_BEFORE)
    end = min(len(text_), pos + WINDOW_AFTER)
    if start > 0:
        space = text_.find(" ", start, pos)
        start = space + 1 if space >= 0 else start
    if end < len(text_):
        space = text_.rfind(" ", pos, end)
        end = space if space > pos else end
    prefix = ELLIPSIS if start > 0 else ""
    suffix = ELLIPSIS if end < len(text_) else ""
    return prefix + text_[start:end].strip() + suffix


def cut(excerpt: str, size: int) -> str:
    """Shorten an excerpt to at most ``size`` characters at a word boundary.

    Args:
        excerpt: Excerpt text.
        size: Maximum length including the trailing ``...``.

    Returns:
        The shortened excerpt.
    """
    body = excerpt[: size - len(ELLIPSIS)]
    space = body.rfind(" ")
    if space > 0:
        body = body[:space]
    return body.rstrip() + ELLIPSIS
