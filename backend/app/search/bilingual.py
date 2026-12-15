"""Hebrew and English names of the same course terms, so a question finds either wording.

Developer note: lecturers switch languages mid-sentence ("נריץ את ה-Kruskal על הגרף"), so the
transcript may hold "knapsack" where the student typed "תרמיל". The query keeps its own words
first; the other language's words are searched as a second lexical list and fused with lower
priority, so an exact match still ranks first.
"""

from dataclasses import dataclass

from app.search.tokenize import HEBREW_PREFIX, STOP_WORDS, WORD

# Each entry lists the Hebrew and English phrases of one term. A phrase is matched as whole
# words; each Hebrew word may carry attached prefix letters (see ``MAX_PREFIXES``).
TERMS: tuple[tuple[tuple[str, ...], tuple[str, ...]], ...] = (
    (("גרף", "גרפים"), ("graph", "graphs")),
    (("עץ פורש",), ("mst", "spanning tree", "spanning trees")),
    (("עץ", "עצים"), ("tree", "trees")),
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
    (("מחרוזת", "מחרוזות"), ("string", "strings")),
    (("רקורסיה",), ("recursion",)),
    (("מיון",), ("sort", "sorting")),
    (("ערימה", "ערימות"), ("heap", "heaps")),
    (("תור", "תורים"), ("queue", "queues")),
    (("מחסנית", "מחסניות"), ("stack", "stacks")),
    (("טבלה", "טבלאות"), ("table", "tables")),
    (("הוכחה", "הוכחות"), ("proof", "proofs")),
    (("אינדוקציה",), ("induction",)),
    (("ארכיטקטורה",), ("architecture",)),
    (("שירות", "שירותים"), ("service", "services", "microservice", "microservices")),
    (("בדיקה",), ("test", "tests", "testing")),
    (("צומת", "צמתים", "קודקוד", "קודקודים"), ("vertex", "vertices", "node", "nodes")),
    (("קשת", "קשתות", "צלע", "צלעות"), ("edge", "edges")),
    (("מעגל", "מעגלים"), ("cycle", "cycles")),
    (("חיפוש לרוחב",), ("bfs",)),
    (("חיפוש לעומק",), ("dfs",)),
    (("מסלול קצר",), ("shortest path",)),
    (("מסד נתונים",), ("database", "databases")),
    (("אלגוריתם", "אלגוריתמים"), ("algorithm", "algorithms")),
)
# "ובגרף" carries two prefix letters (ו, ב); three never occur in course language.
MAX_PREFIXES = 2
# Words where a specific attached Hebrew prefix forms a common unrelated word ("בתור" = "as a").
FORBIDDEN_PREFIX: dict[str, str] = {"תור": "ב"}


@dataclass(frozen=True)
class _CompiledTerm:
    """Pre-tokenized Hebrew and English phrases and expansion words for one term."""

    hebrew_phrases: tuple[tuple[str, ...], ...]
    english_phrases: tuple[tuple[str, ...], ...]
    hebrew_words: tuple[str, ...]
    english_words: tuple[str, ...]


def _words(phrase: str) -> tuple[str, ...]:
    """Split a phrase into lowercase words."""
    return tuple(w.lower() for w in WORD.findall(phrase))


def _search_words(phrases: tuple[str, ...]) -> tuple[str, ...]:
    """Return the searchable words of phrases: lowercase, no stop words."""
    return tuple(w for phrase in phrases for w in _words(phrase) if w not in STOP_WORDS)


_COMPILED_TERMS: tuple[_CompiledTerm, ...] = tuple(
    _CompiledTerm(
        hebrew_phrases=tuple(_words(p) for p in hebrew),
        english_phrases=tuple(_words(p) for p in english),
        hebrew_words=_search_words(hebrew),
        english_words=_search_words(english),
    )
    for hebrew, english in TERMS
)


def _matches_word(word: str, target: str) -> bool:
    """Return True when ``word`` equals ``target`` or carries allowed Hebrew prefix letters."""
    if word == target:
        return True
    forbidden = FORBIDDEN_PREFIX.get(target, "")
    for n in range(1, MAX_PREFIXES + 1):
        head, rest = word[:n], word[n:]
        if rest == target and all(c in HEBREW_PREFIX and c not in forbidden for c in head):
            return True
    return False


def _contains(words: tuple[str, ...], phrase: tuple[str, ...]) -> bool:
    """Return True when the words hold the phrase, each word possibly with prefixes.

    Developer note: Hebrew puts the article on every word of a term ("העץ הפורש"), so each
    word is compared without its prefixes, not only the first.
    """
    n = len(phrase)
    return any(
        all(_matches_word(w, p) for p, w in zip(phrase, words[i : i + n], strict=True))
        for i in range(len(words) - n + 1)
    )


def expand(query: str, tokens: list[str]) -> list[str]:
    """Return the other language's words for every course term the question names.

    Args:
        query: The question as typed.
        tokens: The question's own search words, which are never repeated.

    Returns:
        New search words in first-seen order; empty when the question names no known term.
    """
    words = _words(query)
    extra: list[str] = []
    for term in _COMPILED_TERMS:
        if any(_contains(words, p) for p in term.hebrew_phrases):
            extra.extend(term.english_words)
        if any(_contains(words, p) for p in term.english_phrases):
            extra.extend(term.hebrew_words)
    own = set(tokens)
    return [w for w in dict.fromkeys(extra) if w not in own]
