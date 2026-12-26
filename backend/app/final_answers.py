"""Compare a typed final answer with its key, one function per final format.

Every function is pure: it takes the student's text and the key and returns whether they
match, or raises ``GradingError`` when the text cannot be read in the key's format (the
student then sees why and can fix a typo, instead of losing the points to it).
"""

import math
import re
from collections import Counter
from collections.abc import Sequence
from fractions import Fraction

from kitzur_contracts.final_keys import (
    EdgeListFinalKey,
    ExactStringFinalKey,
    FinalKey,
    NumberFinalKey,
    SequenceFinalKey,
)

from app import messages
from app.final_text import (
    DASH,
    FULL_STOP,
    clean,
    clean_key,
    edge_signs,
    joins_names,
    normalize_edge,
    plain_comparisons,
    plain_number,
    without_full_stop,
)
from app.grading_errors import GradingError, GradingErrorCode
from app.solvers.validation import exact

# Separators between sequence items and between edges: commas, semicolons and whitespace.
ITEM_SEPARATORS = re.compile(r"[,;\s]+")
# Brackets a student may wrap a whole sequence in: "[0, 0, 1]", "{A, B}" or "(0, 0, 1)".
LIST_BRACKETS = "[]{}()"
# Brackets around a whole edge list; parentheses are left alone since they mark pairs.
EDGE_LIST_BRACKETS = "[]{}"
# One parenthesized pair: "(A,B)" or "( A B )".
PAIR = re.compile(r"\(([^()]*)\)")
# Inside a pair: a comma, whitespace or a dash (arrows are read as dashes).
PAIR_SEPARATORS = re.compile(r"\s*[,\s-]\s*")
# A dash with any spaces around it, so "A - B" reads as "A-B".
DASHED = re.compile(r"\s*-\s*")
# Arrows as typed ("->", "-->", "=>", ">") or pasted.
ARROW = re.compile("[-=]*>|[\u2192\u21d2\u27f6\u27f9\u2794\u279c]")
ARROW_GAP = " "
# "A - B" in a sequence whose items hold dashes. "x -1" is left alone: that dash is a sign.
SPACED_DASH = re.compile(r"(?<=\w)\s*-\s+(?=\w)")
# Signs that an item was split in the wrong place: a stray bracket, bar or left arrow, an item
# made only of joining signs, a dash at its end, or a leading dash that is not a number's sign.
STRAY = re.compile(
    r"[\[\](){}|\u2190\u21d0]|^[-<>=/.:]+$|-$|^-(?![\d.\u221e])",
)
# A label's colon ("order:"), or a full stop that is not a decimal point ("A."). Apart from STRAY,
# so a key item holding one of these does not excuse a stray dash.
LABEL_OR_STOP = re.compile(r":|\.$|(?<!\d)\.(?!\d)")
OPEN_PAIR = "("
PAIR_SIZE = 2
# A plain decimal or scientific number. Stricter than float(), which also reads "1_000".
NUMBER = re.compile(r"[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?")
# A key with more decimals than this is a rounded result (7/3), not a value to type exactly.
EXACT_DECIMALS = 3
# Half of the last digit of an answer rounded to two decimals, the usual rounding on paper.
ROUNDING_MARGIN = Fraction(5, 1000)
# Near zero that margin would accept 0 for 0.004, so it is also at most this share of the key.
ROUNDING_SHARE = Fraction(5, 100)


def _fold(text: str, case_sensitive: bool) -> str:
    """Return the text as compared: case-folded unless the key is case sensitive."""
    return text if case_sensitive else text.casefold()


def _same(given: Sequence[str] | Sequence[tuple[str, str]], key: Sequence, ordered: bool) -> bool:
    """Compare two lists in order, or as multisets when order does not matter."""
    return list(given) == list(key) if ordered else Counter(given) == Counter(key)


def _number_tolerance(key: NumberFinalKey) -> Fraction:
    """Return the key's tolerance, or a rounding margin for a long decimal with none.

    Developer note: nobody can type 7/3 in full, so with zero tolerance such a key had no right
    answer. A key of up to ``EXACT_DECIMALS`` decimals can be typed and stays exact.
    """
    value = exact(key.value)
    if key.tolerance or (value * 10**EXACT_DECIMALS).is_integer():
        return exact(key.tolerance)
    return min(ROUNDING_MARGIN, abs(value) * ROUNDING_SHARE)


def match_number(part_id: str, text: str, key: NumberFinalKey) -> bool:
    """A number matches when it is within the key's tolerance, edge included.

    Developer note: the exact value is built from the float and not from the typed text, because
    the fraction of a text such as ``1e-999999999`` would fill the memory.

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
    return abs(exact(value) - exact(key.value)) <= _number_tolerance(key)


def split_items(text: str) -> list[str]:
    """Split a typed list into items, ignoring brackets around the whole list.

    Args:
        text: Such as ``"0, 0, 1, 2"``, ``"[A B C]"`` or ``"(0, 0, 1)"``.

    Returns:
        The non-empty items.
    """
    return [item for item in ITEM_SEPARATORS.split(text.strip().strip(LIST_BRACKETS)) if item]


def _joins(item: str) -> bool:
    """Return whether an item holds an arrow, or a dash that is not its leading sign."""
    return ARROW.search(item) is not None or DASH in item[1:]


def _unclear(items: list[str], expected: list[str]) -> bool:
    """Return whether typed items look split in the wrong place, judged by the key's own items.

    Developer note: only the shape is compared, never the value, so a readable wrong answer is
    still graded wrong. A sign that some key item also holds is part of an item, not a typo.
    One item longer than every key item is several typed together (``ABCD``); a shorter one is
    a readable, incomplete answer. In a longer list that is too short, an item made of key items
    (``AB, C``) is joined too.
    """
    if len(items) == 1 < len(expected) and len(items[0]) > max(map(len, expected)):
        return True
    if len(items) < len(expected) and any(joins_names(item, expected) for item in items):
        return True
    return any(
        any(looks_wrong(item) for item in items) and not any(looks_wrong(item) for item in expected)
        for looks_wrong in (_joins, STRAY.search, LABEL_OR_STOP.search)
    )


def match_sequence(part_id: str, text: str, key: SequenceFinalKey) -> bool:
    """A sequence matches item for item (or as a multiset when the key is unordered).

    Developer note: arrows separate items, unless the key's items are themselves joined
    (``A->B``); then arrows and dashes are one sign. A dash never separates, because ``-1`` is
    an item: ``A-B-C`` is an error to fix.

    Raises:
        GradingError: The text holds no item, or its items cannot be told apart.
    """
    typed = without_full_stop(text, key.items)
    expected = key.items
    if any(_joins(item) for item in key.items):
        typed = SPACED_DASH.sub(DASH, ARROW.sub(DASH, typed))
        expected = [ARROW.sub(DASH, item) for item in key.items]
    else:
        typed = ARROW.sub(ARROW_GAP, typed)
    items = split_items(typed)
    if not items:
        raise GradingError(
            GradingErrorCode.SEQUENCE_EMPTY,
            part_id,
            messages.SEQUENCE_EMPTY.format(part_id=part_id),
        )
    if _unclear(items, expected):
        raise GradingError(
            GradingErrorCode.SEQUENCE_UNCLEAR,
            part_id,
            messages.SEQUENCE_UNCLEAR.format(part_id=part_id, value=text),
        )
    given = [_fold(plain_number(item), key.case_sensitive) for item in items]
    wanted = [_fold(plain_number(item), key.case_sensitive) for item in expected]
    return _same(given, wanted, key.ordered)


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
    stripped = ARROW.sub(DASH, text).strip().strip(EDGE_LIST_BRACKETS)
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


def match_edge_list(part_id: str, text: str, key: EdgeListFinalKey) -> bool:
    """An edge list matches edge for edge (or as a set of edges when the key is unordered).

    Developer note: a sign that no node of the key holds is a typo or a note stuck to a node
    (``[A``, ``B)``, ``A<``, ``B:5``), so it is an error to fix. An unknown letter is not: that
    is a readable wrong answer.

    Raises:
        GradingError: The text is not an edge list.
    """
    typed = without_full_stop(text, [end for edge in key.edges for end in edge])
    given = [normalize_edge(edge, key.directed) for edge in parse_edges(part_id, typed)]
    expected = [normalize_edge(edge, key.directed) for edge in key.edges]
    if edge_signs(given) - edge_signs(expected):
        raise _edge_error(part_id, text)
    return _same(given, expected, key.ordered)


def match_exact_string(part_id: str, text: str, key: ExactStringFinalKey) -> bool:
    """A string matches after the key's whitespace and case rules are applied.

    A full stop that closes only the typed text is dropped.
    """

    def normal(value: str) -> str:
        """Apply the key's rules to one side."""
        plain = plain_comparisons(value)
        spaced = "".join(plain.split()) if key.ignore_whitespace else plain.strip()
        return _fold(spaced, key.case_sensitive)

    given, wanted = normal(text), normal(key.value)
    return wanted in (given, given.removesuffix(FULL_STOP))


def match_final(part_id: str, text: str, key: FinalKey) -> bool:
    """Compare a typed answer with a key of any final format.

    Both sides are cleaned first: invisible marks cannot be seen or fixed, and dashes, quotes
    and powers that look alike count as one.

    Args:
        part_id: Part being graded, for error messages.
        text: The student's text.
        key: The part's key.

    Returns:
        True when the answer matches.

    Raises:
        GradingError: The text cannot be read in the key's format.
    """
    text, key = clean(text), clean_key(key)
    match key:
        case NumberFinalKey():
            return match_number(part_id, text, key)
        case SequenceFinalKey():
            return match_sequence(part_id, text, key)
        case EdgeListFinalKey():
            return match_edge_list(part_id, text, key)
        case ExactStringFinalKey():
            return match_exact_string(part_id, text, key)
