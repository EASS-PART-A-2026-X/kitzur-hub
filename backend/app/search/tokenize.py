"""Query tokenizing: Hebrew and Latin words minus stop words."""

import re
from importlib.resources import files

# One word per line, UTF-8; read once at import. Edit the file, not this module, to tune them.
STOP_WORDS = frozenset((files(__package__) / "stop_words.txt").read_text(encoding="utf-8").split())


# Geresh and gershayim stay inside Hebrew words (צ'אט, מנכ"ל) instead of splitting them.
WORD = re.compile(r"[א-ת]+(?:['\"׳״][א-ת]+)*|[A-Za-z0-9]+")


# Hebrew one-letter prefixes (ב, ל, ה, מ, ו, כ, ש) that attach to a word.
HEBREW_PREFIX = "בלהמוכש"


def tokenize(query: str) -> list[str]:
    """Split a question into unique lowercase search words without stop words.

    Args:
        query: Free-text question.

    Returns:
        Words in first-seen order.
    """
    words = (w.lower() for w in WORD.findall(query))
    return list(dict.fromkeys(w for w in words if w not in STOP_WORDS))
