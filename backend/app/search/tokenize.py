"""Query tokenizing: Hebrew and Latin words minus stop words."""

import re
from importlib.resources import files

from app.text_normalize import normalize_marks

# One word per line, UTF-8; read once at import. Edit the file, not this module, to tune them.
STOP_WORDS = frozenset((files(__package__) / "stop_words.txt").read_text(encoding="utf-8").split())


# Geresh and gershayim stay inside Hebrew words (צ'אט, מנכ"ל) instead of splitting them.
WORD = re.compile(r"[א-ת]+(?:['\"][א-ת]+)*|[A-Za-z0-9]+")
# Terms that mean nothing without their symbols: C++, C#, O(n), O(log(n)).
SYMBOL_TERM = re.compile(
    r"(?<![a-z0-9])(?:[a-z]\+\+|[a-z]#|o\((?:[^()]|\([^()]*\))+\))", re.IGNORECASE
)


# Hebrew one-letter prefixes (ב, ל, ה, מ, ו, כ, ש) that attach to a word.
HEBREW_PREFIX = "בלהמוכש"
# A Hebrew word this long or longer may carry a one-letter prefix ("בתרמיל" -> "תרמיל").
PREFIXED_WORD_MIN = 4


def split_words(text: str) -> list[str]:
    """Return a text's lowercase words, with niqqud and quote variants normalized."""
    return [w.lower() for w in WORD.findall(normalize_marks(text))]


def tokenize(query: str) -> list[str]:
    """Split a question into unique lowercase search words without stop words.

    Args:
        query: Free-text question.

    Returns:
        Symbol terms (``c++``, ``o(n)``), then words, each in first-seen order.
    """
    words = [*(term.lower() for term in SYMBOL_TERM.findall(query)), *split_words(query)]
    return list(dict.fromkeys(w for w in words if w not in STOP_WORDS))


def bare_forms(words: list[str]) -> list[str]:
    """Return the words without a leading Hebrew prefix letter, for those that may carry one.

    Args:
        words: Lowercase words, as ``tokenize`` returns them.

    Returns:
        New words in first-seen order; stop words and words already given are left out.
    """
    bare = (w[1:] for w in words if len(w) >= PREFIXED_WORD_MIN and w[0] in HEBREW_PREFIX)
    return [w for w in dict.fromkeys(bare) if w not in STOP_WORDS and w not in words]
