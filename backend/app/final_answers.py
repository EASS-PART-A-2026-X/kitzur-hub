"""Compare a typed final answer with its key, one function per final format.

Every function is pure: it takes the student's text and the key and returns whether they
match, or raises ``GradingError`` when the text cannot be read in the key's format (the
student then sees why and can fix a typo, instead of losing the points to it).
"""

import math
import re
from collections import Counter
from collections.abc import Sequence

from kitzur_contracts.final_keys import (
    EdgeListFinalKey,
    ExactStringFinalKey,
    FinalKey,
    NumberFinalKey,
    SequenceFinalKey,
)

from app import messages
from app.grading_errors import GradingError, GradingErrorCode

# Separators between sequence items and between edges: commas, semicolons and whitespace.
ITEM_SEPARATORS = re.compile(r"[,;\s]+")
# Brackets a student may wrap a whole sequence in: "[0, 0, 1]", "{A, B}" or "(0, 0, 1)".
LIST_BRACKETS = "[]{}()"
# Brackets around a whole edge list; parentheses are left alone since they mark pairs.
EDGE_LIST_BRACKETS = "[]{}"
# One parenthesized pair: "(A,B)" or "( A B )".
PAIR = re.compile(r"\(([^()]*)\)")
# Inside a pair: a comma, whitespace or a dash (arrows are read as dashes).
PAIR_SEPARATORS = re.compile(r"\s*(?:->|[,\s-])\s*")
# A dash or arrow with any spaces around it, so "A - B" and "A -> B" read as "A-B".
DASHED = re.compile(r"\s*(?:->|-)\s*")
DASH = "-"
OPEN_PAIR = "("
PAIR_SIZE = 2
# Direction marks a Hebrew keyboard or a copy from an RTL page adds around typed text.
BIDI_MARKS = re.compile("[\u200e\u200f\u202a-\u202e\u2066-\u2069]")
# A plain decimal or scientific number. Stricter than float(), which also reads "1_000".
NUMBER = re.compile(r"[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?")


def _fold(text: str, case_sensitive: bool) -> str:
    """Return the text as compared: case-folded unless the key is case sensitive."""
    return text if case_sensitive else text.casefold()


def _same(given: Sequence[str] | Sequence[tuple[str, str]], key: Sequence, ordered: bool) -> bool:
    """Compare two lists in order, or as multisets when order does not matter."""
    return list(given) == list(key) if ordered else Counter(given) == Counter(key)


def match_number(part_id: str, text: str, key: NumberFinalKey) -> bool:
    """A number matches when it is within the key's tolerance.

    Raises:
        GradingError: The text is not a finite number.
    """
    stripped = text.strip()
    value = float(stripped) if NUMBER.fullmatch(stripped) else math.nan
    if not math.isfinite(value):
        raise GradingError(
            GradingErrorCode.NUMBER_INVALID,
            part_id,
            messages.NUMBER_INVALID.format(part_id=part_id, value=text),
        )
    return abs(value - key.value) <= key.tolerance


def split_items(text: str) -> list[str]:
    """Split a typed list into items, ignoring brackets around the whole list.

    Args:
        text: Such as ``"0, 0, 1, 2"``, ``"[A B C]"`` or ``"(0, 0, 1)"``.

    Returns:
        The non-empty items.
    """
    return [item for item in ITEM_SEPARATORS.split(text.strip().strip(LIST_BRACKETS)) if item]


def match_sequence(part_id: str, text: str, key: SequenceFinalKey) -> bool:
    """A sequence matches item for item (or as a multiset when the key is unordered).

    Raises:
        GradingError: The text holds no item.
    """
    items = split_items(text)
    if not items:
        raise GradingError(
            GradingErrorCode.SEQUENCE_EMPTY,
            part_id,
            messages.SEQUENCE_EMPTY.format(part_id=part_id),
        )
    given = [_fold(item, key.case_sensitive) for item in items]
    expected = [_fold(item, key.case_sensitive) for item in key.items]
    return _same(given, expected, key.ordered)


def _edge_error(part_id: str, text: str) -> GradingError:
    """Build the error for text that is not an edge list."""
    return GradingError(
        GradingErrorCode.EDGE_INVALID,
        part_id,
        messages.EDGE_INVALID.format(part_id=part_id, value=text),
    )


def parse_edges(part_id: str, text: str) -> list[tuple[str, str]]:
    """Read edges written as ``A-B, B-C``, ``A -> B`` or ``(A,B) (B,C)``.

    Developer note: in the pair form every character outside the pairs must be a separator, so
    ``(A,B) X-Y`` is an error to fix, not the edge ``A-B`` with the rest ignored.

    Args:
        part_id: Part being graded, for the error message.
        text: The typed edge list.

    Returns:
        The edges in the order typed.

    Raises:
        GradingError: An edge does not have exactly two ends, or text sits outside the pairs.
    """
    stripped = text.strip().strip(EDGE_LIST_BRACKETS)
    if OPEN_PAIR in stripped:
        if ITEM_SEPARATORS.sub("", PAIR.sub("", stripped)):
            raise _edge_error(part_id, text)
        chunks = PAIR.findall(stripped)
    else:
        chunks = [item for item in ITEM_SEPARATORS.split(DASHED.sub(DASH, stripped)) if item]
    edges: list[tuple[str, str]] = []
    for chunk in chunks:
        ends = [end for end in PAIR_SEPARATORS.split(chunk.strip()) if end]
        if len(ends) != PAIR_SIZE:
            raise _edge_error(part_id, text)
        edges.append((ends[0], ends[1]))
    if not edges:
        raise _edge_error(part_id, text)
    return edges


def normalize_edge(edge: tuple[str, str], directed: bool) -> tuple[str, str]:
    """Case-fold an edge's ends and, for an undirected edge, sort them.

    Developer note: node names are compared case-insensitively because graph keys use letters
    and a student typing ``a-b`` for ``A-B`` means the same edge.

    Args:
        edge: The two ends.
        directed: Whether ``(u, v)`` and ``(v, u)`` differ.

    Returns:
        The comparable edge.
    """
    source, target = (end.casefold() for end in edge)
    return (source, target) if directed else (min(source, target), max(source, target))


def match_edge_list(part_id: str, text: str, key: EdgeListFinalKey) -> bool:
    """An edge list matches edge for edge (or as a set of edges when the key is unordered).

    Raises:
        GradingError: The text is not an edge list.
    """
    given = [normalize_edge(edge, key.directed) for edge in parse_edges(part_id, text)]
    expected = [normalize_edge(edge, key.directed) for edge in key.edges]
    return _same(given, expected, key.ordered)


def match_exact_string(part_id: str, text: str, key: ExactStringFinalKey) -> bool:
    """A string matches after the key's whitespace and case rules are applied."""

    def normal(value: str) -> str:
        """Apply the key's rules to one side."""
        spaced = "".join(value.split()) if key.ignore_whitespace else value.strip()
        return _fold(spaced, key.case_sensitive)

    return normal(text) == normal(key.value)


def match_final(part_id: str, text: str, key: FinalKey) -> bool:
    """Compare a typed answer with a key of any final format.

    Direction marks are removed first: they are invisible, so the student cannot see or fix them.

    Args:
        part_id: Part being graded, for error messages.
        text: The student's text.
        key: The part's key.

    Returns:
        True when the answer matches.

    Raises:
        GradingError: The text cannot be read in the key's format.
    """
    text = BIDI_MARKS.sub("", text)
    match key:
        case NumberFinalKey():
            return match_number(part_id, text, key)
        case SequenceFinalKey():
            return match_sequence(part_id, text, key)
        case EdgeListFinalKey():
            return match_edge_list(part_id, text, key)
        case ExactStringFinalKey():
            return match_exact_string(part_id, text, key)
