"""Query tokenizing: Hebrew and Latin words minus stop words."""

import re

STOP_WORDS = frozenset(
    {
        "מה", "מי", "איך", "למה", "מתי", "איפה", "האם", "את", "של", "על", "עם", "אל", "או",
        "גם", "כי", "אם", "זה", "זו", "זאת", "הוא", "היא", "הם", "הן", "יש", "אין", "לא", "כן",
        "כל", "רק", "עוד", "כמו", "אבל", "אז", "אני", "אתה", "אנחנו", "עד", "כך", "שם", "לו",
        "לה", "לי", "לך", "בו", "בה", "בי", "פה", "אך", "אף", "מן", "די", "the", "is", "are",
        "what", "how", "why", "and", "or", "in", "on", "of", "to", "for", "a", "an",
    }
)  # fmt: skip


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
