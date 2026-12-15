"""0/1 knapsack by dynamic programming: best value, the full table and one chosen set."""

from dataclasses import dataclass

from kitzur_contracts.final_keys import NumberFinalKey, SequenceFinalKey

from app import messages
from app.solvers.limits import (
    ITEM_ID_MAX,
    KNAPSACK_CAPACITY_MAX,
    KNAPSACK_CELLS_MAX,
    KNAPSACK_ITEMS_MAX,
)
from app.solvers.types import KnapsackItem, SolverInputError, solver_key
from app.solvers.validation import require_at_most, require_unique_names


@dataclass(frozen=True)
class KnapsackResult:
    """The solved instance.

    Attributes:
        max_value: The best total value within the capacity.
        dp_table: ``dp_table[i][w]`` is the best value using the first ``i`` items with
            capacity ``w``; size ``(len(items) + 1) x (capacity + 1)``.
        chosen_ids: Ids of one optimal set, in input order.
        total_weight: Total weight of the chosen set.
        tie_broken: True when another optimal set exists, so ``chosen_ids`` is the tie rule's pick.
    """

    max_value: int
    dp_table: list[list[int]]
    chosen_ids: list[str]
    total_weight: int
    tie_broken: bool

    def max_value_key(self) -> NumberFinalKey:
        """Return the best value as a number key."""
        return solver_key(NumberFinalKey, value=self.max_value)

    def chosen_key(self) -> SequenceFinalKey | None:
        """Return the chosen ids as an unordered sequence key, or None when nothing is chosen."""
        if not self.chosen_ids:
            return None
        return solver_key(SequenceFinalKey, items=self.chosen_ids, ordered=False)


def solve_knapsack_01(items: list[KnapsackItem], capacity: int) -> KnapsackResult:
    """Solve a 0/1 knapsack instance.

    Args:
        items: The items, in the order the table rows follow.
        capacity: The knapsack capacity.

    Returns:
        The best value, the table, one optimal set, its weight and whether a tie chose it.

    Raises:
        SolverInputError: On a capacity that is not a whole number, a negative capacity, weight or
            value, an empty, too long or repeated id, or an instance over the size limits.
    """
    _validate(items, capacity)
    table = [[0] * (capacity + 1)]
    for item in items:
        above = table[-1]
        row = list(above)
        for w in range(item.weight, capacity + 1):
            row[w] = max(above[w], above[w - item.weight] + item.value)
        table.append(row)
    chosen, tie_broken = _reconstruct(items, table, capacity)
    return KnapsackResult(
        max_value=table[-1][capacity],
        dp_table=table,
        chosen_ids=[item.id for item in chosen],
        total_weight=sum(item.weight for item in chosen),
        tie_broken=tie_broken,
    )


def _reconstruct(
    items: list[KnapsackItem], table: list[list[int]], capacity: int
) -> tuple[list[KnapsackItem], bool]:
    """Walk the table back from the bottom-right cell to one optimal set.

    Developer note: this is the textbook trace. Item ``i`` is taken only when its row changed the
    cell (``table[i][w] != table[i - 1][w]``); when taking and skipping give the same value the
    item is skipped. So among several optimal sets the trace keeps the one the earlier rows reach,
    and the answer is the same every run. Any other optimal set agrees with the trace down to some
    step and then makes the other choice there, so a step where both choices are optimal is
    exactly when another optimal set exists.

    Args:
        items: The items.
        table: The filled table.
        capacity: The capacity (the starting column).

    Returns:
        The chosen items in input order, and whether a step could have gone either way.
    """
    chosen: list[KnapsackItem] = []
    tie_broken = False
    w = capacity
    for i in range(len(items), 0, -1):
        item = items[i - 1]
        best = table[i][w]
        can_take = item.weight <= w and table[i - 1][w - item.weight] + item.value == best
        if best != table[i - 1][w]:
            chosen.append(item)
            w -= item.weight
        elif can_take:
            tie_broken = True
    chosen.reverse()
    return chosen, tie_broken


def _validate(items: list[KnapsackItem], capacity: int) -> None:
    """Reject inputs the table cannot represent or that are too large to fill.

    Args:
        items: The items.
        capacity: The capacity.

    Raises:
        SolverInputError: On the first bad value.
    """
    # bool is an int subclass, so it is excluded by name.
    if isinstance(capacity, bool) or not isinstance(capacity, int):
        raise SolverInputError(messages.CAPACITY_NOT_INT.format(capacity=capacity))
    if capacity < 0:
        raise SolverInputError(messages.NEGATIVE_CAPACITY.format(capacity=capacity))
    require_at_most(capacity, KNAPSACK_CAPACITY_MAX, messages.CAPACITY_TOO_LARGE)
    require_at_most(len(items), KNAPSACK_ITEMS_MAX, messages.TOO_MANY_ITEMS)
    cells = (len(items) + 1) * (capacity + 1)
    require_at_most(cells, KNAPSACK_CELLS_MAX, messages.TABLE_TOO_LARGE)
    require_unique_names(
        (item.id for item in items), messages.EMPTY_ITEM_ID, messages.DUPLICATE_ITEM_ID, ITEM_ID_MAX
    )
    for item in items:
        if item.weight < 0:
            raise SolverInputError(
                messages.NEGATIVE_WEIGHT.format(item_id=item.id, weight=item.weight)
            )
        if item.value < 0:
            raise SolverInputError(
                messages.NEGATIVE_VALUE.format(item_id=item.id, value=item.value)
            )
