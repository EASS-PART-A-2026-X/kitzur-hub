"""Clean the text of a typed final answer and of its key, so both are compared alike."""

import re
from collections.abc import Sequence

from kitzur_contracts.final_keys import (
    DASH_SIGNS,
    EdgeListFinalKey,
    ExactStringFinalKey,
    FinalKey,
    SequenceFinalKey,
)

from app.text_normalize import normalize_marks

DASH = "-"
# Every dash a keyboard, a PDF or an editor writes for "-".
DASHES = re.compile(f"[{DASH_SIGNS}]")
# Direction marks and zero-width characters that a Hebrew keyboard or a copied page adds.
INVISIBLE_MARKS = re.compile("[\u061c\u200b-\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]")
FULL_STOP = "."
# The full stop that ends a list, before or after the list's closing brackets.
LIST_STOP = re.compile(r"\.(?=[\])}\s]*$)")
# Raised digits and n, and the plain characters typed after "^" instead. Raised signs stay: a
# plain "-" would split an edge.
RAISED = "⁰¹²³⁴⁵⁶⁷⁸⁹ⁿ"
LOWERED = str.maketrans(RAISED, "0123456789n")
RAISED_RUN = re.compile(f"[{RAISED}]+")
POWER = "^"
COMPARISONS = str.maketrans({"≤": "<=", "≥": ">="})
# A plain decimal, in parts: sign, whole digits, decimals.
DECIMAL = re.compile(r"([+-]?)(\d*)(?:\.(\d*))?")
ZERO = "0"


def clean(text: str) -> str:
    """Remove invisible marks and write look-alike dashes, quotes and powers in one way."""
    dashed = DASHES.sub(DASH, INVISIBLE_MARKS.sub("", text))
    return RAISED_RUN.sub(_typed_power, normalize_marks(dashed))


def _typed_power(run: re.Match[str]) -> str:
    """Write raised characters as they are typed: ``²`` is ``^2``."""
    return POWER + run[0].translate(LOWERED)


def plain_comparisons(text: str) -> str:
    """Write ``≤`` and ``≥`` as ``<=`` and ``>=``.

    Developer note: only for exact strings; in a list the ``>`` would read as an arrow.
    """
    return text.translate(COMPARISONS)


def without_full_stop(text: str, names: Sequence[str]) -> str:
    """Drop the full stop that closes a typed list, unless a name in the key ends with one."""
    stripped = text.strip()
    if any(name.endswith(FULL_STOP) for name in names):
        return stripped
    return LIST_STOP.sub("", stripped)


def plain_number(item: str) -> str:
    """Write a decimal in its shortest form, so ``+1``, ``1.0`` and ``1`` are one item.

    Developer note: leading zeros of whole digits stay, because ``01`` and ``1`` are different
    binary codes.

    Args:
        item: One sequence item.

    Returns:
        The short decimal, or the item itself when it is not a plain decimal.
    """
    parts = DECIMAL.fullmatch(item)
    if parts is None or not (parts[2] or parts[3]):
        return item
    whole, decimals = parts[2] or ZERO, (parts[3] or "").rstrip(ZERO)
    number = f"{whole}{FULL_STOP}{decimals}" if decimals else whole
    return DASH + number if parts[1] == DASH else number


def joins_names(item: str, names: Sequence[str]) -> bool:
    """Return whether an item is several of the names typed together, such as ``AB``.

    Args:
        item: One typed item.
        names: The key's items.

    Returns:
        True when the item is not a name but splits into names, ignoring case.
    """
    typed, folded = item.casefold(), {name.casefold() for name in names}
    ends = {0}
    for start in range(len(typed)):
        if start in ends:
            ends |= {start + len(name) for name in folded if typed.startswith(name, start)}
    return typed not in folded and len(typed) in ends


def clean_key(key: FinalKey) -> FinalKey:
    """Return a key whose texts are cleaned like the student's."""
    match key:
        case SequenceFinalKey():
            return key.model_copy(update={"items": [clean(item) for item in key.items]})
        case EdgeListFinalKey():
            edges = [(clean(source), clean(target)) for source, target in key.edges]
            return key.model_copy(update={"edges": edges})
        case ExactStringFinalKey():
            return key.model_copy(update={"value": clean(key.value)})
    return key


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


def edge_signs(edges: list[tuple[str, str]]) -> set[str]:
    """Return the characters in the edges' ends that are neither letters nor digits."""
    return {char for edge in edges for end in edge for char in end if not char.isalnum()}
