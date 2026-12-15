"""Huffman codes with a tie rule."""

import heapq
import itertools
import math
import random
import re

import pytest
from kitzur_contracts.solver_inputs import HuffmanTieRule
from pydantic import ValidationError

from app import messages
from app.solvers.huffman import AVERAGE_BITS_TOLERANCE, HuffmanResult, solve_huffman
from app.solvers.limits import HUFFMAN_SYMBOLS_MAX
from app.solvers.types import HuffmanSymbol, SolverInputError

CLRS = {"a": 45, "b": 13, "c": 12, "d": 16, "e": 9, "f": 5}


def _huffman(
    frequencies: dict[str, float], rule: HuffmanTieRule = HuffmanTieRule.LEXICOGRAPHIC
) -> HuffmanResult:
    """Solve a ``symbol -> frequency`` map, symbols in its order."""
    symbols = [HuffmanSymbol(symbol=s, frequency=f) for s, f in frequencies.items()]
    return solve_huffman(symbols, rule)


def _optimal_cost(weights: list[float]) -> float:
    """Optimal weighted path length: the sum of all merged weights of any Huffman run."""
    heap = list(weights)
    heapq.heapify(heap)
    cost = 0.0
    while len(heap) > 1:
        merged = heapq.heappop(heap) + heapq.heappop(heap)
        cost += merged
        heapq.heappush(heap, merged)
    return cost


def test_clrs_example() -> None:
    """CLRS figure 16.5: the textbook codes and 224 bits per 100 characters, no tie."""
    result = _huffman(CLRS)
    assert result.codes == {
        "a": "0",
        "b": "101",
        "c": "100",
        "d": "111",
        "e": "1101",
        "f": "1100",
    }
    assert result.weighted_path_length == 224
    assert result.average_bits == pytest.approx(2.24)
    assert result.merge_order == [
        (("f",), ("e",), 14),
        (("c",), ("b",), 25),
        (("f", "e"), ("d",), 30),
        (("c", "b"), ("f", "e", "d"), 55),
        (("a",), ("c", "b", "f", "e", "d"), 100),
    ]
    assert not result.tie_broken


def test_codes_follow_input_order() -> None:
    """The codes map lists symbols in input order."""
    assert list(_huffman(CLRS).codes) == list(CLRS)


def test_single_symbol_gets_code_zero() -> None:
    """One symbol: code "0", one bit per symbol, no merges."""
    result = _huffman({"A": 5})
    assert result.codes == {"A": "0"}
    assert result.weighted_path_length == 5
    assert result.average_bits == 1
    assert result.merge_order == []
    assert not result.tie_broken


def test_lexicographic_rule_puts_smaller_symbol_first() -> None:
    """Equal weights: the subtree holding the smallest symbol is popped first (left, bit 0)."""
    result = _huffman({"A": 1, "B": 1, "C": 2, "D": 2})
    assert result.codes == {"A": "100", "B": "101", "C": "11", "D": "0"}
    assert result.merge_order == [
        (("A",), ("B",), 2),
        (("A", "B"), ("C",), 4),
        (("D",), ("A", "B", "C"), 6),
    ]
    assert result.tie_broken


def test_lexicographic_rule_ranks_a_subtree_by_its_smallest_symbol() -> None:
    """Subtree "AD" ties with "B" at weight 2 and wins through "A", not loses through "D"."""
    result = _huffman({"A": 1, "D": 1, "B": 2, "C": 2})
    assert result.merge_order == [
        (("A",), ("D",), 2),
        (("A", "D"), ("B",), 4),
        (("C",), ("A", "D", "B"), 6),
    ]
    assert result.codes == {"A": "100", "D": "101", "B": "11", "C": "0"}


def test_oldest_first_rule_lets_new_subtrees_lose_ties() -> None:
    """Under OLDEST_FIRST a merged subtree waits behind older ones of the same weight."""
    result = _huffman({"A": 1, "B": 1, "C": 2, "D": 2}, HuffmanTieRule.OLDEST_FIRST)
    assert result.codes == {"A": "00", "B": "01", "C": "10", "D": "11"}
    assert result.merge_order == [
        (("A",), ("B",), 2),
        (("C",), ("D",), 4),
        (("A", "B"), ("C", "D"), 6),
    ]
    assert result.tie_broken


def test_tie_rules_differ_on_input_order() -> None:
    """LEXICOGRAPHIC ignores input order; OLDEST_FIRST follows it."""
    frequencies = {"B": 1, "A": 1}
    assert _huffman(frequencies).codes == {"B": "1", "A": "0"}
    assert _huffman(frequencies, HuffmanTieRule.OLDEST_FIRST).codes == {"B": "0", "A": "1"}


def test_all_equal_weights_give_a_balanced_code() -> None:
    """Four equal weights: every code has two bits, assigned in name order."""
    result = _huffman({"D": 1, "C": 1, "B": 1, "A": 1})
    assert result.codes == {"D": "11", "C": "10", "B": "01", "A": "00"}


def test_fractional_frequencies() -> None:
    """Probabilities work like counts."""
    result = _huffman({"x": 0.5, "y": 0.25, "z": 0.25})
    assert result.codes == {"x": "0", "y": "10", "z": "11"}
    assert result.weighted_path_length == 1.5
    assert result.average_bits == 1.5


def test_decimal_frequencies_tie_as_on_paper() -> None:
    """Break-it check: 0.1 + 0.2 ties with 0.3 exactly, so "ab" leaves first and gets bit 0."""
    result = _huffman({"a": 0.1, "b": 0.2, "c": 0.3})
    assert result.codes == {"a": "00", "b": "01", "c": "1"}
    assert result.merge_order == [(("a",), ("b",), 0.3), (("a", "b"), ("c",), 0.6)]
    assert result.weighted_path_length == 0.9
    assert result.average_bits == 1.5
    assert result.tie_broken


def test_unique_weights_are_not_a_tie() -> None:
    """Break-it check: distinct weights at every merge, so no tie decided the code."""
    assert not _huffman({"x": 0.6, "y": 0.3, "z": 0.1}).tie_broken


def test_tie_with_the_subtree_left_behind_is_detected() -> None:
    """Weights 1, 2, 2: the second pick ties with the one that waits."""
    result = _huffman({"a": 1, "b": 2, "c": 2})
    assert result.merge_order[0] == (("a",), ("b",), 3)
    assert result.tie_broken


def test_multi_character_symbols_keep_their_labels() -> None:
    """Labels are symbol tuples, so "ab" + "c" and "a" + "bc" stay apart."""
    result = _huffman({"ab": 1, "c": 1, "a": 3, "bc": 3})
    assert result.merge_order == [
        (("ab",), ("c",), 2),
        (("ab", "c"), ("a",), 5),
        (("bc",), ("ab", "c", "a"), 8),
    ]


def _is_prefix_free(codes: list[str]) -> bool:
    """True when no code is a prefix of another."""
    return not any(a.startswith(b) for a, b in itertools.permutations(codes, 2))


@pytest.mark.parametrize("rule", list(HuffmanTieRule))
def test_codes_are_optimal_and_prefix_free(rule: HuffmanTieRule) -> None:
    """Break-it check: prefix-free, Kraft sum exactly 1, and an optimal weighted path length."""
    rng = random.Random(16)
    for _ in range(200):
        count = rng.randint(2, 9)
        frequencies = {chr(ord("A") + i): float(rng.randint(1, 6)) for i in range(count)}
        result = _huffman(frequencies, rule)
        codes = list(result.codes.values())
        assert _is_prefix_free(codes)
        assert set("".join(codes)) <= {"0", "1"}
        assert math.fsum(2.0 ** -len(c) for c in codes) == 1
        assert result.weighted_path_length == pytest.approx(
            _optimal_cost(list(frequencies.values()))
        )
        assert sum(m[2] for m in result.merge_order) == pytest.approx(result.weighted_path_length)
        assert len(result.merge_order) == count - 1


def test_same_input_same_code() -> None:
    """The code is a function of the input and the rule."""
    assert _huffman(CLRS) == _huffman(dict(CLRS))


def test_encode() -> None:
    """A text encodes to its symbols' codes back to back."""
    result = _huffman(CLRS)
    assert result.encode("fab") == "11000101"
    assert result.encode("") == ""


def test_encode_rejects_unknown_symbol() -> None:
    """A character without a code is a solver error."""
    with pytest.raises(
        SolverInputError, match=re.escape(messages.UNKNOWN_SYMBOL.format(symbol="z"))
    ):
        _huffman(CLRS).encode("az")


def test_keys() -> None:
    """Encoding and single codes are exact strings; lengths are number keys."""
    result = _huffman(CLRS)
    assert result.encoding_key("fab").model_dump(mode="json") == {
        "format": "exact_string",
        "value": "11000101",
        "case_sensitive": False,
        "ignore_whitespace": True,
    }
    assert result.code_key("e").value == "1101"
    assert result.weighted_path_length_key().model_dump(mode="json") == {
        "format": "number",
        "value": 224.0,
        "tolerance": 0.0,
    }
    with pytest.raises(SolverInputError):
        result.code_key("q")
    with pytest.raises(SolverInputError, match="at least 1 character"):
        result.encoding_key("")


def test_average_bits_key_is_rounded_with_a_tolerance() -> None:
    """5/3 bits per symbol: the key shows 1.6667 and accepts a student's 1.67."""
    result = _huffman({"a": 1, "b": 1, "c": 1})
    assert result.average_bits == pytest.approx(5 / 3)
    key = result.average_bits_key()
    assert key.model_dump(mode="json") == {
        "format": "number",
        "value": 1.6667,
        "tolerance": AVERAGE_BITS_TOLERANCE,
    }
    assert abs(1.67 - key.value) <= key.tolerance


def test_sum_too_large_for_a_float_is_rejected() -> None:
    """Two huge frequencies overflow a float when merged: a solver error, not infinity."""
    with pytest.raises(SolverInputError, match=re.escape(messages.NON_FINITE_RESULT)):
        _huffman({"a": 1e308, "b": 1e308})


def test_symbols_are_strict() -> None:
    """A bool or a text is not a frequency."""
    with pytest.raises(ValidationError):
        HuffmanSymbol.model_validate({"symbol": "a", "frequency": True})
    with pytest.raises(ValidationError):
        HuffmanSymbol.model_validate({"symbol": "a", "frequency": "2"})


@pytest.mark.parametrize(
    ("frequencies", "message"),
    [
        ({}, messages.EMPTY_ALPHABET),
        (
            {f"s{i}": 1.0 for i in range(HUFFMAN_SYMBOLS_MAX + 1)},
            messages.TOO_MANY_SYMBOLS.format(
                limit=HUFFMAN_SYMBOLS_MAX, count=HUFFMAN_SYMBOLS_MAX + 1
            ),
        ),
        ({"": 1.0}, messages.EMPTY_SYMBOL),
        ({"A": 0.0}, messages.NON_POSITIVE_FREQUENCY.format(symbol="A", frequency=0.0)),
        ({"A": 2.0, "B": -1.0}, messages.NON_POSITIVE_FREQUENCY.format(symbol="B", frequency=-1.0)),
        ({"A": math.nan}, messages.NON_POSITIVE_FREQUENCY.format(symbol="A", frequency=math.nan)),
        ({"A": math.inf}, messages.NON_POSITIVE_FREQUENCY.format(symbol="A", frequency=math.inf)),
    ],
)
def test_rejects_bad_input(frequencies: dict[str, float], message: str) -> None:
    """Each bad alphabet raises the solver error with its message."""
    with pytest.raises(SolverInputError, match=re.escape(message)):
        _huffman(frequencies)


def test_rejects_a_repeated_symbol() -> None:
    """A symbol listed twice is a solver error."""
    symbols = [HuffmanSymbol(symbol="a", frequency=1), HuffmanSymbol(symbol="a", frequency=2)]
    with pytest.raises(
        SolverInputError, match=re.escape(messages.DUPLICATE_SYMBOL.format(item_id="a"))
    ):
        solve_huffman(symbols)
