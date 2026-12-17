"""Quote normalization used to check that a citation repeats the lecturer's words."""

from kitzur_contracts.limits import QUOTE_MAX

# Quote marks and ellipses a model adds around or inside a quote.
QUOTE_TRIM = ".…\"'״׳ "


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
    """Return the quote only if the excerpt really contains it.

    Developer note: a citation shows the quote as the lecturer's words, so a paraphrase or an
    invented sentence must never pass. Normalizing first lets a faithful quote with different
    spacing still count.

    Args:
        quote: Quote from the model.
        excerpt: Excerpt that was sent to the model for this segment.
        limit: Longest quote kept.

    Returns:
        The normalized quote, at most ``limit`` characters, or None when the excerpt lacks it.
    """
    cleaned = normalize_quote(quote)
    return clip_quote(cleaned, limit) if cleaned and cleaned in normalize_quote(excerpt) else None
