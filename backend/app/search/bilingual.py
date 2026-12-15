"""Hebrew and English names of the same course terms, so a question finds either wording.

Developer note: lecturers switch languages mid-sentence ("נריץ את ה-Kruskal על הגרף"), so the
transcript may hold "knapsack" where the student typed "תרמיל". The query keeps its own words
first; the other language's words are searched as a second lexical list and fused with lower
priority, so an exact match still ranks first.
"""

from app.search.tokenize import HEBREW_PREFIX, STOP_WORDS, WORD

# Each entry lists the Hebrew and English phrases of one term. A phrase is matched as whole
# words; each Hebrew word may carry attached prefix letters (see ``MAX_PREFIXES``).
TERMS: tuple[tuple[tuple[str, ...], tuple[str, ...]], ...] = (
    (("גרף", "גרפים"), ("graph",)),
    (("עץ פורש",), ("mst", "spanning tree")),
    (("תכנות דינמי", "תכנון דינמי"), ("dp", "dynamic programming")),
    (("תרמיל",), ("knapsack",)),
    (("סיבוכיות",), ("complexity",)),
    (("הופמן",), ("huffman",)),
    (("חמדן", "חמדני"), ("greedy",)),
    (("הפרד ומשול",), ("divide and conquer",)),
    (("קרוסקל",), ("kruskal",)),
    (("פרים",), ("prim",)),
    (("דייקסטרה", "דיקסטרה"), ("dijkstra",)),
    (("זרימה",), ("flow",)),
    (("מחרוזת", "מחרוזות"), ("string",)),
    (("רקורסיה",), ("recursion",)),
    (("מיון",), ("sort", "sorting")),
    (("ערימה",), ("heap",)),
    (("תור",), ("queue",)),
    (("מחסנית",), ("stack",)),
    (("טבלה",), ("table",)),
    (("הוכחה",), ("proof",)),
    (("אינדוקציה",), ("induction",)),
    (("ארכיטקטורה",), ("architecture",)),
    (("שירות", "שירותים"), ("service", "microservice")),
    (("בדיקה",), ("test", "testing")),
    (("צומת", "קודקוד"), ("vertex", "node")),
    (("קשת", "צלע"), ("edge",)),
    (("מעגל",), ("cycle",)),
    (("חיפוש לרוחב",), ("bfs",)),
    (("חיפוש לעומק",), ("dfs",)),
    (("מסלול קצר",), ("shortest path",)),
    (("מסד נתונים",), ("database",)),
)
# "ובגרף" carries two prefix letters (ו, ב); three never occur in course language.
MAX_PREFIXES = 2


def _words(phrase: str) -> tuple[str, ...]:
    """Split a phrase into lowercase words."""
    return tuple(w.lower() for w in WORD.findall(phrase))


def _stems(word: str) -> set[str]:
    """Return a word and the word with up to ``MAX_PREFIXES`` Hebrew prefix letters removed."""
    stems = {word}
    for n in range(1, MAX_PREFIXES + 1):
        head, rest = word[:n], word[n:]
        if len(rest) > 1 and all(c in HEBREW_PREFIX for c in head):
            stems.add(rest)
    return stems


def _contains(words: list[str], phrase: tuple[str, ...]) -> bool:
    """Return True when the words hold the phrase, each word possibly with prefixes.

    Developer note: Hebrew puts the article on every word of a term ("העץ הפורש"), so each
    word is compared without its prefixes, not only the first.
    """
    n = len(phrase)
    return any(
        all(p in _stems(w) for p, w in zip(phrase, words[i : i + n], strict=True))
        for i in range(len(words) - n + 1)
    )


def _search_words(phrases: tuple[str, ...]) -> list[str]:
    """Return the searchable words of phrases: lowercase, no stop words."""
    return [w for phrase in phrases for w in _words(phrase) if w not in STOP_WORDS]


def expand(query: str, tokens: list[str]) -> list[str]:
    """Return the other language's words for every course term the question names.

    Args:
        query: The question as typed.
        tokens: The question's own search words, which are never repeated.

    Returns:
        New search words in first-seen order; empty when the question names no known term.
    """
    words = list(_words(query))
    extra: list[str] = []
    for hebrew, english in TERMS:
        hebrew_words = [_words(p) for p in hebrew]
        english_words = [_words(p) for p in english]
        if any(_contains(words, p) for p in hebrew_words):
            extra += _search_words(english)
        if any(_contains(words, p) for p in english_words):
            extra += _search_words(hebrew)
    own = set(tokens)
    return [w for w in dict.fromkeys(extra) if w not in own]
