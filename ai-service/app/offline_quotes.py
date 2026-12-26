"""Verbatim quotes the keyless offline models take from a spoken segment around a cue."""

import re

from kitzur_contracts.quotes import clip_quote

# Transcript blocks run for minutes, so a cue is quoted with its own sentence, not the block start.
SENTENCE_BREAK = re.compile(r"(?<=[.?!])\s+")


def spoken_sentences(text: str) -> list[str]:
    """Split a segment's text into sentences, with whitespace collapsed."""
    return SENTENCE_BREAK.split(" ".join(text.split()))


def cue_quote(sentence: str, cue: str, limit: int) -> str:
    """Quote a sentence so that its cue is always inside the quote.

    Args:
        sentence: A sentence that contains the cue.
        cue: The words the quote must show.
        limit: Longest quote.

    Returns:
        The sentence clipped to ``limit``, starting at the cue's word when the cue sits too late
        to survive the clip.
    """
    start = sentence.index(cue)
    if start + len(cue) >= limit:
        return clip_quote(sentence[sentence.rfind(" ", 0, start) + 1 :], limit)
    return clip_quote(sentence, limit)
