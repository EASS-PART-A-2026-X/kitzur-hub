"""0/1 knapsack and KMP prefix function solvers."""

import itertools
import random
import re

import pytest
from kitzur_contracts.limits import SEQUENCE_ITEMS_MAX
from pydantic import ValidationError

from app import messages
from app.solvers.kmp import solve_kmp_prefix
from app.solvers.knapsack import solve_knapsack_01
from app.solvers.limits import (
    ITEM_ID_MAX,
    KNAPSACK_CAPACITY_MAX,
    KNAPSACK_CELLS_MAX,
    KNAPSACK_ITEMS_MAX,
    PATTERN_MAX,
)
from app.solvers.types import KnapsackItem, SolverInputError


def _items(*rows: tuple[str, int, int]) -> list[KnapsackItem]:
    """Build items from ``(id, weight, value)`` rows."""
    return [KnapsackItem(id=i, weight=w, value=v) for i, w, v in rows]


def _brute_force(items: list[KnapsackItem], capacity: int) -> int:
    """Best value over every subset that fits."""
    best = 0
    for size in range(len(items) + 1):
        for subset in itertools.combinations(items, size):
            if sum(i.weight for i in subset) <= capacity:
                best = max(best, sum(i.value for i in subset))
    return best


def test_textbook_instance() -> None:
    """Weights 1,3,4,5 and values 1,4,5,7 with capacity 7: value 9 from items b and c."""
    result = solve_knapsack_01(_items(("a", 1, 1), ("b", 3, 4), ("c", 4, 5), ("d", 5, 7)), 7)
    assert result.max_value == 9
    assert result.chosen_ids == ["b", "c"]
    assert result.total_weight == 7
    assert not result.tie_broken
    assert result.dp_table[-1] == [0, 1, 1, 4, 5, 7, 8, 9]
    assert result.dp_table[2] == [0, 1, 1, 4, 5, 5, 5, 5]


def test_table_shape_and_first_row() -> None:
    """The table has one row per prefix of items and one column per capacity, row 0 all zero."""
    result = solve_knapsack_01(_items(("a", 2, 3), ("b", 3, 4)), 5)
    assert len(result.dp_table) == 3
    assert all(len(row) == 6 for row in result.dp_table)
    assert result.dp_table[0] == [0] * 6


def test_tie_skips_the_later_item() -> None:
    """Two items with equal weight and value: the trace skips the later one on a tie."""
    result = solve_knapsack_01(_items(("first", 2, 5), ("second", 2, 5)), 3)
    assert result.max_value == 5
    assert result.chosen_ids == ["first"]
    assert result.tie_broken


def test_tie_between_sets_is_stable() -> None:
    """{a, b} and {c} both reach 6; the earlier rows' set wins every time."""
    items = _items(("a", 1, 3), ("b", 1, 3), ("c", 2, 6))
    first = solve_knapsack_01(items, 2)
    assert first.chosen_ids == ["a", "b"]
    assert first.tie_broken
    assert solve_knapsack_01(items, 2) == first


def test_chosen_ids_follow_input_order() -> None:
    """The chosen ids are listed in input order, not in trace order."""
    result = solve_knapsack_01(_items(("z", 1, 5), ("y", 1, 5), ("x", 1, 5)), 3)
    assert result.chosen_ids == ["z", "y", "x"]


def test_capacity_zero() -> None:
    """Capacity 0 fits only zero-weight items."""
    result = solve_knapsack_01(_items(("free", 0, 4), ("heavy", 1, 9)), 0)
    assert result.max_value == 4
    assert result.chosen_ids == ["free"]
    assert result.dp_table == [[0], [4], [4]]


def test_zero_weight_items_are_always_taken() -> None:
    """A zero-weight item with positive value is in the chosen set at any capacity."""
    result = solve_knapsack_01(_items(("a", 3, 4), ("free", 0, 2)), 3)
    assert result.max_value == 6
    assert result.chosen_ids == ["a", "free"]
    assert not result.tie_broken


def test_zero_value_item_is_a_tie() -> None:
    """An item worth 0 that fits can be taken or not: both sets are optimal."""
    result = solve_knapsack_01(_items(("a", 1, 5), ("nothing", 1, 0)), 2)
    assert result.chosen_ids == ["a"]
    assert result.tie_broken


def test_no_items() -> None:
    """No items: value 0, empty set, one row of zeros."""
    result = solve_knapsack_01([], 4)
    assert result.max_value == 0
    assert result.chosen_ids == []
    assert result.total_weight == 0
    assert result.dp_table == [[0] * 5]
    assert result.chosen_key() is None


def test_nothing_fits() -> None:
    """Every item is heavier than the capacity."""
    result = solve_knapsack_01(_items(("a", 5, 10), ("b", 6, 12)), 4)
    assert result.max_value == 0
    assert result.chosen_ids == []


def _optimal_sets(items: list[KnapsackItem], capacity: int, best: int) -> int:
    """How many subsets fit and reach the best value."""
    return sum(
        sum(i.weight for i in subset) <= capacity and sum(i.value for i in subset) == best
        for size in range(len(items) + 1)
        for subset in itertools.combinations(items, size)
    )


def test_matches_brute_force_on_random_instances() -> None:
    """Break-it check: value, chosen set and tie flag agree with subset enumeration."""
    rng = random.Random(36)
    for _ in range(200):
        count = rng.randint(0, 7)
        items = _items(*((f"i{n}", rng.randint(0, 6), rng.randint(0, 9)) for n in range(count)))
        capacity = rng.randint(0, 15)
        result = solve_knapsack_01(items, capacity)
        assert result.max_value == _brute_force(items, capacity)
        chosen = [i for i in items if i.id in result.chosen_ids]
        assert sum(i.value for i in chosen) == result.max_value
        assert result.total_weight == sum(i.weight for i in chosen) <= capacity
        assert result.tie_broken == (_optimal_sets(items, capacity, result.max_value) > 1)


def test_keys() -> None:
    """The value is a number key; the chosen set an unordered sequence key."""
    result = solve_knapsack_01(_items(("a", 1, 1), ("b", 3, 4), ("c", 4, 5)), 7)
    assert result.max_value_key().model_dump(mode="json") == {
        "format": "number",
        "value": 9.0,
        "tolerance": 0.0,
    }
    assert result.chosen_key().model_dump(mode="json") == {
        "format": "sequence",
        "items": ["b", "c"],
        "ordered": False,
        "case_sensitive": False,
    }


@pytest.mark.parametrize(
    ("items", "capacity", "message"),
    [
        (_items(("a", 1, 1)), -1, messages.NEGATIVE_CAPACITY.format(capacity=-1)),
        (_items(("", 1, 1)), 3, messages.EMPTY_ITEM_ID),
        (_items(("a", 1, 1), ("a", 2, 2)), 3, messages.DUPLICATE_ITEM_ID.format(item_id="a")),
        (_items(("a", -1, 1)), 3, messages.NEGATIVE_WEIGHT.format(item_id="a", weight=-1)),
        (_items(("a", 1, -2)), 3, messages.NEGATIVE_VALUE.format(item_id="a", value=-2)),
        (_items(("a", 1, 1)), True, messages.CAPACITY_NOT_INT.format(capacity=True)),
        (_items(("a", 1, 1)), 2.5, messages.CAPACITY_NOT_INT.format(capacity=2.5)),
        (
            [],
            KNAPSACK_CAPACITY_MAX + 1,
            messages.CAPACITY_TOO_LARGE.format(
                limit=KNAPSACK_CAPACITY_MAX, count=KNAPSACK_CAPACITY_MAX + 1
            ),
        ),
        (
            _items(*((f"i{n}", 1, 1) for n in range(KNAPSACK_ITEMS_MAX + 1))),
            1,
            messages.TOO_MANY_ITEMS.format(limit=KNAPSACK_ITEMS_MAX, count=KNAPSACK_ITEMS_MAX + 1),
        ),
        (
            _items(*((f"i{n}", 1, 1) for n in range(KNAPSACK_ITEMS_MAX))),
            KNAPSACK_CAPACITY_MAX,
            messages.TABLE_TOO_LARGE.format(
                limit=KNAPSACK_CELLS_MAX,
                count=(KNAPSACK_ITEMS_MAX + 1) * (KNAPSACK_CAPACITY_MAX + 1),
            ),
        ),
        (
            _items(("x" * (ITEM_ID_MAX + 1), 1, 1)),
            3,
            messages.NAME_TOO_LONG.format(name="x" * (ITEM_ID_MAX + 1), limit=ITEM_ID_MAX),
        ),
    ],
)
def test_knapsack_rejects_bad_input(
    items: list[KnapsackItem], capacity: float, message: str
) -> None:
    """Each bad input raises the solver error with its message."""
    with pytest.raises(SolverInputError, match=re.escape(message)):
        solve_knapsack_01(items, capacity)


def test_items_are_strict() -> None:
    """Items refuse extra fields and coerced types."""
    with pytest.raises(ValidationError):
        KnapsackItem.model_validate({"id": "a", "weight": "3", "value": 1})
    with pytest.raises(ValidationError):
        KnapsackItem.model_validate({"id": "a", "weight": 3, "value": 1, "colour": "red"})


@pytest.mark.parametrize(
    ("pattern", "pi"),
    [
        ("ababaca", [0, 0, 1, 2, 3, 0, 1]),
        ("aabaaab", [0, 1, 0, 1, 2, 2, 3]),
        ("abcabcd", [0, 0, 0, 1, 2, 3, 0]),
        ("aaaa", [0, 1, 2, 3]),
        ("abab", [0, 0, 1, 2]),
        ("a", [0]),
        ("abcd", [0, 0, 0, 0]),
    ],
)
def test_prefix_function(pattern: str, pi: list[int]) -> None:
    """Prefix function values as in CLRS (0-based positions)."""
    assert solve_kmp_prefix(pattern).pi == pi


def _naive_pi(pattern: str) -> list[int]:
    """Prefix function by trying every proper prefix length."""
    return [
        max(k for k in range(i + 1) if pattern[:k] == pattern[i + 1 - k : i + 1])
        for i in range(len(pattern))
    ]


def test_prefix_function_matches_definition_on_random_patterns() -> None:
    """Break-it check: the fast prefix function equals the definition."""
    rng = random.Random(6)
    for _ in range(300):
        pattern = "".join(rng.choice("ab") for _ in range(rng.randint(1, 12)))
        assert solve_kmp_prefix(pattern).pi == _naive_pi(pattern)


def test_prefix_key() -> None:
    """The prefix function is an ordered sequence of number strings."""
    assert solve_kmp_prefix("abab").sequence_key().model_dump(mode="json") == {
        "format": "sequence",
        "items": ["0", "0", "1", "2"],
        "ordered": True,
        "case_sensitive": False,
    }


def test_prefix_key_longer_than_a_sequence_key_is_a_solver_error() -> None:
    """A pattern within the limit can still have more values than a sequence key holds."""
    result = solve_kmp_prefix("a" * (SEQUENCE_ITEMS_MAX + 1))
    with pytest.raises(SolverInputError, match=f"at most {SEQUENCE_ITEMS_MAX} items"):
        result.sequence_key()


def test_prefix_function_counts_code_points() -> None:
    """A letter with a combining mark is two positions."""
    assert solve_kmp_prefix("\u05d1\u05bc\u05d1").pi == [0, 0, 1]


def test_bad_pattern_is_rejected() -> None:
    """An empty pattern has no prefix function; an over-long one is refused."""
    with pytest.raises(SolverInputError, match=messages.EMPTY_PATTERN):
        solve_kmp_prefix("")
    too_long = messages.PATTERN_TOO_LONG.format(limit=PATTERN_MAX, count=PATTERN_MAX + 1)
    with pytest.raises(SolverInputError, match=re.escape(too_long)):
        solve_kmp_prefix("a" * (PATTERN_MAX + 1))
