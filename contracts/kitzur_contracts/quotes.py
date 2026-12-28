"""Quote normalization and language guards shared by contracts, backend, AI service and evals."""

import re

from kitzur_contracts.limits import QUOTE_MAX, QUOTE_MIN_WORDS

# Quote marks and ellipses a model adds around or inside a quote.
QUOTE_TRIM = ".…\"'״׳ "
# Hebrew attaches single-letter prefixes (ו, ב, כ, ל, מ, ש, ה) directly to the following word.
HEBREW_PREFIX = "[ובכלמשה]"
# Scripts that must never leak into Hebrew answers (observed in Qwen4 and MiMo during benchmarks).
FOREIGN_SCRIPT_RANGES: tuple[tuple[str, str], ...] = (
    ("\u0400", "\u04ff"),  # Cyrillic
    ("\u0600", "\u06ff"),  # Arabic
    ("\u0750", "\u077f"),  # Arabic Supplement
    ("\u3040", "\u30ff"),  # Hiragana and Katakana
    ("\u3400", "\u4dbf"),  # CJK Unified Ideographs Extension A
    ("\u4e00", "\u9fff"),  # CJK Unified Ideographs
    ("\uac00", "\ud7af"),  # Hangul Syllables
    ("\ufb50", "\ufdff"),  # Arabic Presentation Forms-A
    ("\ufe70", "\ufeff"),  # Arabic Presentation Forms-B
)


def has_foreign_script(text: str) -> bool:
    """Return True when ``text`` contains an Arabic, CJK or Cyrillic character.

    Leaves Hebrew, Latin (English CS terms), Greek math symbols and math operators untouched.

    Args:
        text: Displayed text to inspect.

    Returns:
        True when any character falls inside ``FOREIGN_SCRIPT_RANGES``.
    """
    return any(first <= char <= last for char in text for first, last in FOREIGN_SCRIPT_RANGES)


def normalize_quote(text: str) -> str:
    """Collapse whitespace and strip quote marks so a faithful quote compares equal.

    Args:
        text: Quote or excerpt.

    Returns:
        The normalized text.
    """
    return " ".join(text.split()).strip(QUOTE_TRIM)


def clip_quote(quote: str, limit: int = QUOTE_MAX) -> str:
    """Cut a quote to ``limit`` characters, keeping a verbatim prefix.

    Args:
        quote: Quote with whitespace collapsed.
        limit: Longest allowed quote.

    Returns:
        The quote, shortened at a word boundary when it is too long.
    """
    if len(quote) <= limit:
        return quote
    head = quote[:limit]
    space = head.rfind(" ")
    return head[:space] if space > 0 else head


def grounded_quote(quote: str, excerpt: str, limit: int = QUOTE_MAX) -> str | None:
    """Return the quote only if the excerpt really contains it at word boundaries.

    Developer note: a citation shows the quote as the lecturer's words, so a paraphrase, a
    single-letter match, or a partial-word substring must never pass. A single-word quote is
    accepted only when it matches the entire normalized excerpt.

    Args:
        quote: Quote from the model.
        excerpt: Excerpt that was sent to the model for this segment.
        limit: Longest quote kept.

    Returns:
        The normalized quote, at most ``limit`` characters, or None when the excerpt lacks it.
    """
    cleaned = normalize_quote(quote)
    norm_excerpt = normalize_quote(excerpt)
    if not cleaned or not norm_excerpt:
        return None
    if len(cleaned.split()) < QUOTE_MIN_WORDS and cleaned != norm_excerpt:
        return None
    if re.search(rf"(?<!\w){HEBREW_PREFIX}?{re.escape(cleaned)}(?!\w)", norm_excerpt) is None:
        return None
    return clip_quote(cleaned, limit)
