"""Huffman codes with an explicit, deterministic tie rule."""

import heapq
import math
from dataclasses import dataclass
from enum import StrEnum
from fractions import Fraction

from kitzur_contracts.final_keys import ExactStringFinalKey, NumberFinalKey

from app import messages
from app.solvers.limits import HUFFMAN_SYMBOLS_MAX, ITEM_ID_MAX
from app.solvers.types import HuffmanSymbol, SolverInputError, solver_key
from app.solvers.validation import exact, require_at_most, require_unique_names, to_float

LEFT_BIT = "0"
RIGHT_BIT = "1"
# An encoded text is its symbols' codes back to back.
CODE_JOIN = ""
# A leaf alone has no bits yet; each merge above it prepends one.
LEAF_CODE = ""
# Students round the average code length to two decimals, so it is graded within one hundredth.
AVERAGE_BITS_TOLERANCE = 0.01
# The average is stored rounded, well below the tolerance, so the key shows a clean number.
AVERAGE_BITS_DECIMALS = 4

# A subtree's symbols in leaf order, such as ``("f", "e")``; tuples keep multi-character symbols
# apart, where joined text would not ("ab" + "c" and "a" + "bc").
type Label = tuple[str, ...]


class HuffmanTieRule(StrEnum):
    """Which of two equal-weight subtrees leaves the queue first.

    ``LEXICOGRAPHIC``: the one holding the smallest symbol (by Python string order).
    ``OLDEST_FIRST``: the one created first; leaves are created in input order, and each merged
    subtree is newer than everything before it, so new subtrees lose ties.
    """

    LEXICOGRAPHIC = "lexicographic"
    OLDEST_FIRST = "oldest_first"


@dataclass(frozen=True)
class _Subtree:
    """A queue entry: its exact weight, its tie rank and its symbols' codes inside it."""

    weight: Fraction
    rank: int
    codes: dict[str, str]


@dataclass(frozen=True)
class HuffmanResult:
    """A Huffman code.

    Attributes:
        codes: Each symbol's code, in input order.
        weighted_path_length: Sum of frequency times code length.
        average_bits: ``weighted_path_length`` divided by the total frequency.
        merge_order: Each merge as ``(left symbols, right symbols, merged weight)``.
        tie_broken: True when equal weights met at a merge, so the codes are the tie rule's pick.
    """

    codes: dict[str, str]
    weighted_path_length: float
    average_bits: float
    merge_order: list[tuple[Label, Label, float]]
    tie_broken: bool

    def _code(self, symbol: str) -> str:
        """Return one symbol's code.

        Raises:
            SolverInputError: If the symbol has no code.
        """
        if symbol not in self.codes:
            raise SolverInputError(messages.UNKNOWN_SYMBOL.format(symbol=symbol))
        return self.codes[symbol]

    def encode(self, text: str) -> str:
        """Encode a text whose symbols are single characters.

        Args:
            text: The text.

        Returns:
            The concatenated codes.

        Raises:
            SolverInputError: If a character has no code.
        """
        return CODE_JOIN.join(self._code(symbol) for symbol in text)

    def encoding_key(self, text: str) -> ExactStringFinalKey:
        """Return the encoding of ``text`` as an exact string key.

        Raises:
            SolverInputError: If a character has no code, or the encoding is empty or too long.
        """
        return solver_key(ExactStringFinalKey, value=self.encode(text))

    def code_key(self, symbol: str) -> ExactStringFinalKey:
        """Return one symbol's code as an exact string key.

        Raises:
            SolverInputError: If the symbol has no code.
        """
        return solver_key(ExactStringFinalKey, value=self._code(symbol))

    def weighted_path_length_key(self) -> NumberFinalKey:
        """Return the weighted path length as an exact number key."""
        return solver_key(NumberFinalKey, value=self.weighted_path_length)

    def average_bits_key(self) -> NumberFinalKey:
        """Return the average bits per symbol, graded within ``AVERAGE_BITS_TOLERANCE``."""
        return solver_key(
            NumberFinalKey,
            value=round(self.average_bits, AVERAGE_BITS_DECIMALS),
            tolerance=AVERAGE_BITS_TOLERANCE,
        )


def solve_huffman(
    symbols: list[HuffmanSymbol], tie_rule: HuffmanTieRule = HuffmanTieRule.LEXICOGRAPHIC
) -> HuffmanResult:
    """Build a Huffman code.

    Developer note: weights are exact fractions of the decimals given (``0.1 + 0.2`` is ``3/10``),
    so ties the exam has on paper are ties here. The queue is keyed by ``(weight, rank)`` and
    ranks are unique, so every pop is determined. Under ``LEXICOGRAPHIC`` the rank is the position
    of the subtree's smallest symbol in sorted order (subtrees hold disjoint symbols); under
    ``OLDEST_FIRST`` it is a creation counter. The first subtree popped becomes the left child
    (bit ``0``), the second the right (bit ``1``). A merge used the tie rule when its two
    subtrees weigh the same (which one gets ``0``) or the second ties with the next one left
    (which one joins). A single symbol gets the code ``0``.

    Args:
        symbols: The symbols and their frequencies, in input order.
        tie_rule: How to order subtrees of equal weight.

    Returns:
        The codes, their weighted path length and average length, the merges in order, and
        whether a tie decided them.

    Raises:
        SolverInputError: If there is no symbol or too many, a symbol is empty, too long or
            repeated, a frequency is not a positive finite number, or a sum overflows.
    """
    _validate(symbols)
    queue = _leaves(symbols, tie_rule)
    created = len(queue)
    merges: list[tuple[Label, Label, float]] = []
    tie_broken = False
    while len(queue) > 1:
        left = heapq.heappop(queue)[-1]
        right = heapq.heappop(queue)[-1]
        tie_broken |= left.weight == right.weight or (bool(queue) and queue[0][0] == right.weight)
        rank = min(left.rank, right.rank) if tie_rule is HuffmanTieRule.LEXICOGRAPHIC else created
        created += 1
        codes = {s: LEFT_BIT + c for s, c in left.codes.items()}
        codes |= {s: RIGHT_BIT + c for s, c in right.codes.items()}
        merged = _Subtree(weight=left.weight + right.weight, rank=rank, codes=codes)
        merges.append((tuple(left.codes), tuple(right.codes), to_float(merged.weight)))
        heapq.heappush(queue, (merged.weight, merged.rank, merged))
    root = queue[0][-1].codes
    codes = {s.symbol: root[s.symbol] or LEFT_BIT for s in symbols}
    path_length = sum(exact(s.frequency) * len(codes[s.symbol]) for s in symbols)
    total = sum(exact(s.frequency) for s in symbols)
    return HuffmanResult(
        codes=codes,
        weighted_path_length=to_float(path_length),
        average_bits=to_float(path_length / total),
        merge_order=merges,
        tie_broken=tie_broken,
    )


def _leaves(
    symbols: list[HuffmanSymbol], tie_rule: HuffmanTieRule
) -> list[tuple[Fraction, int, _Subtree]]:
    """Build the starting queue, one leaf per symbol.

    Args:
        symbols: The validated symbols.
        tie_rule: The tie rule, which decides each leaf's rank.

    Returns:
        A heap of ``(weight, rank, leaf)`` entries.
    """
    names = [s.symbol for s in symbols]
    if tie_rule is HuffmanTieRule.LEXICOGRAPHIC:
        names.sort()
    ranks = {name: rank for rank, name in enumerate(names)}
    queue = [
        (
            exact(s.frequency),
            ranks[s.symbol],
            _Subtree(weight=exact(s.frequency), rank=ranks[s.symbol], codes={s.symbol: LEAF_CODE}),
        )
        for s in symbols
    ]
    heapq.heapify(queue)
    return queue


def _validate(symbols: list[HuffmanSymbol]) -> None:
    """Reject an empty or too large alphabet, bad symbols and bad frequencies.

    Args:
        symbols: The input symbols.

    Raises:
        SolverInputError: On the first bad entry.
    """
    if not symbols:
        raise SolverInputError(messages.EMPTY_ALPHABET)
    require_at_most(len(symbols), HUFFMAN_SYMBOLS_MAX, messages.TOO_MANY_SYMBOLS)
    require_unique_names(
        (s.symbol for s in symbols), messages.EMPTY_SYMBOL, messages.DUPLICATE_SYMBOL, ITEM_ID_MAX
    )
    for s in symbols:
        if not (math.isfinite(s.frequency) and s.frequency > 0):
            raise SolverInputError(
                messages.NON_POSITIVE_FREQUENCY.format(symbol=s.symbol, frequency=s.frequency)
            )
