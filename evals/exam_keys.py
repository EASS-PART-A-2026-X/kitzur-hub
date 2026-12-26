"""Solves a saved solver part again from the stimulus the student sees, and checks its key.

Developer note: nothing here calls ``app.solvers`` or ``app.mock_exams``. The answers follow the
textbook definitions, by other methods than the backend's, so a solver bug cannot vouch for its
own key. An instance with two right answers fails too: its key would mark one of them wrong.
"""

import re
from collections.abc import Callable
from fractions import Fraction

from kitzur_contracts.final_keys import EdgeListFinalKey, FinalKey, NumberFinalKey, SequenceFinalKey
from kitzur_contracts.stimuli import GraphStimulus, Stimulus, StringStimulus, TableStimulus
from kitzur_contracts.templates import SolverKind

# The knapsack table's caption ends with its capacity: "W = 10".
CAPACITY = re.compile(r"=\s*(\d+)\s*$")
# A vertex named in a sentence stands alone, never inside a longer word.
WHOLE_WORD = r"(?<!\w){name}(?!\w)"
# The backend stores an average rounded to four decimals, so a right key is at most this far off.
KEY_ROUNDING = Fraction(1, 10_000)
# Two best sets are enough to know that the answer is not unique.
TIED = 2
NO_VALUE = -1

type Edges = list[tuple[Fraction, str, str]]
type Neighbors = dict[str, list[str]]


def _is_number(key: FinalKey, expected: Fraction) -> bool:
    """True when a number key holds the expected value, up to its stored rounding."""
    return isinstance(key, NumberFinalKey) and abs(Fraction(key.value) - expected) <= KEY_ROUNDING


def _knapsack(stimulus: Stimulus) -> tuple[int, list[frozenset[str]]]:
    """Return the best value of a knapsack table and up to two sets per load that reach it.

    Raises:
        ValueError: The stimulus is not a knapsack table.
    """
    capacity = CAPACITY.search(getattr(stimulus, "caption", None) or "")
    if not isinstance(stimulus, TableStimulus) or capacity is None:
        raise ValueError(stimulus.id)
    best: dict[int, tuple[int, list[frozenset[str]]]] = {0: (0, [frozenset()])}
    for name, weight, value in stimulus.rows:
        after = dict(best)
        for used, (total, sets) in best.items():
            load, worth = used + int(weight), total + int(value)
            known, known_sets = after.get(load, (NO_VALUE, []))
            if load > int(capacity[1]) or worth < known:
                continue
            taken = [chosen | {name} for chosen in sets]
            after[load] = (worth, (taken if worth > known else [*known_sets, *taken])[:TIED])
        best = after
    top = max(total for total, _ in best.values())
    return top, [chosen for total, sets in best.values() if total == top for chosen in sets]


def _knapsack_value(key: FinalKey, stimulus: Stimulus, _texts: list[str]) -> bool:
    """True when the key is the best value."""
    return _is_number(key, Fraction(_knapsack(stimulus)[0]))


def _knapsack_items(key: FinalKey, stimulus: Stimulus, _texts: list[str]) -> bool:
    """True when the key is the only best set."""
    return isinstance(key, SequenceFinalKey) and _knapsack(stimulus)[1] == [frozenset(key.items)]


def _kmp(key: FinalKey, stimulus: Stimulus, _texts: list[str]) -> bool:
    """True when every value is the longest proper prefix that is also a suffix."""
    if not isinstance(key, SequenceFinalKey) or not isinstance(stimulus, StringStimulus):
        return False
    heads = [stimulus.value[:end] for end in range(1, len(stimulus.value) + 1)]
    pi = [max(k for k in range(len(head)) if head.endswith(head[:k])) for head in heads]
    return key.items == [str(value) for value in pi]


def _huffman(key: FinalKey, stimulus: Stimulus, _texts: list[str]) -> bool:
    """True when the key is the average code length: every merge adds its weight once."""
    if not isinstance(stimulus, TableStimulus):
        return False
    weights = [Fraction(frequency) for _, frequency in stimulus.rows]
    total, cost = sum(weights), Fraction()
    while len(weights) > 1:
        first, second, *rest = sorted(weights)
        cost += first + second
        weights = [first + second, *rest]
    return _is_number(key, cost / total)


def _edges(graph: GraphStimulus) -> tuple[Edges, list[set[str]]]:
    """Split a graph into its numbered edges and the ends of its variable-weight ones."""
    fixed: Edges = []
    variable: list[set[str]] = []
    for edge in graph.edges:
        try:
            fixed.append((Fraction(edge.weight or ""), edge.source, edge.target))
        except ValueError:
            variable.append({edge.source, edge.target})
    return fixed, variable


def _threshold(key: FinalKey, stimulus: Stimulus, _texts: list[str]) -> bool:
    """True when the key is the weight at which the fixed edges join the variable edge's ends.

    Developer note: Kruskal takes the variable edge exactly while its ends are still apart.
    """
    if not isinstance(stimulus, GraphStimulus):
        return False
    fixed, variable = _edges(stimulus)
    if len(variable) != 1:
        return False
    groups = [{node.id} for node in stimulus.nodes]
    for weight, u, v in sorted(fixed):
        joined = set().union(*(group for group in groups if group & {u, v}))
        groups = [group for group in groups if not group & joined] + [joined]
        if variable[0] <= joined:
            return _is_number(key, weight)
    return False


def _starts(nodes: list[str], texts: list[str]) -> list[str]:
    """Return the vertices named by the nearest text that names any: one of them is the start."""
    for text in texts:
        named = [n for n in nodes if re.search(WHOLE_WORD.format(name=re.escape(n)), text)]
        if named:
            return named
    return []


def _prim_order(nodes: list[str], edges: Edges, start: str) -> list[set[str]] | None:
    """Return the edges Prim adds from ``start``; None on a tie or a disconnected graph."""
    tree, order = {start}, []
    while len(tree) < len(nodes):
        crossing = sorted((w, u, v) for w, u, v in edges if (u in tree) != (v in tree))
        if not crossing or [w for w, _, _ in crossing].count(crossing[0][0]) > 1:
            return None
        _, u, v = crossing[0]
        order.append({u, v})
        tree |= {u, v}
    return order


def _prim(key: FinalKey, stimulus: Stimulus, texts: list[str]) -> bool:
    """True when the key is the one order in which Prim adds edges from the start in the text."""
    if not isinstance(key, EdgeListFinalKey) or not isinstance(stimulus, GraphStimulus):
        return False
    nodes = [node.id for node in stimulus.nodes]
    fixed, variable = _edges(stimulus)
    given = [set(edge) for edge in key.edges]
    return not variable and any(
        _prim_order(nodes, fixed, start) == given for start in _starts(nodes, texts)
    )


def _neighbors(graph: GraphStimulus) -> Neighbors:
    """Return each vertex's neighbours in alphabetical order, as a student reads a drawing."""
    pairs = [(edge.source, edge.target) for edge in graph.edges]
    if not graph.directed:
        pairs += [(target, source) for source, target in pairs]
    return {node.id: sorted(v for u, v in pairs if u == node.id) for node in graph.nodes}


def _bfs(key: FinalKey, stimulus: Stimulus, texts: list[str]) -> bool:
    """True when the key is the BFS order from the start in the text."""
    if not isinstance(key, SequenceFinalKey) or not isinstance(stimulus, GraphStimulus):
        return False
    neighbors = _neighbors(stimulus)
    for start in _starts(list(neighbors), texts):
        order = [start]
        for node in order:
            order.extend(other for other in neighbors[node] if other not in order)
        if order == key.items:
            return True
    return False


def _dfs_order(neighbors: Neighbors, roots: list[str]) -> list[str]:
    """Return the DFS discovery order over the roots, in order."""
    order: list[str] = []
    stack = roots[::-1]
    while stack:
        node = stack.pop()
        if node not in order:
            order.append(node)
            stack.extend(reversed(neighbors[node]))
    return order


def _dfs(key: FinalKey, stimulus: Stimulus, texts: list[str]) -> bool:
    """True when the key is the DFS discovery order from the start in the text.

    Developer note: the drawing does not say whether the search goes on to unreachable vertices,
    so both readings count.
    """
    if not isinstance(key, SequenceFinalKey) or not isinstance(stimulus, GraphStimulus):
        return False
    neighbors = _neighbors(stimulus)
    return any(
        key.items == _dfs_order(neighbors, roots)
        for start in _starts(list(neighbors), texts)
        for roots in ([start], [start, *neighbors])
    )


_CHECKS: dict[SolverKind, Callable[[FinalKey, Stimulus, list[str]], bool]] = {
    SolverKind.KNAPSACK_01_VALUE: _knapsack_value,
    SolverKind.KNAPSACK_01_ITEMS: _knapsack_items,
    SolverKind.KMP_PREFIX: _kmp,
    SolverKind.PRIM_ORDER: _prim,
    SolverKind.MST_EDGE_THRESHOLD: _threshold,
    SolverKind.HUFFMAN_AVG_BITS: _huffman,
    SolverKind.BFS_ORDER: _bfs,
    SolverKind.DFS_ORDER: _dfs,
}


def key_is_right(kind: SolverKind, key: FinalKey, stimulus: Stimulus, texts: list[str]) -> bool:
    """Solve a solver part from its saved stimulus and compare the answer with its key.

    Args:
        kind: The template's solver for the part; never ``SolverKind.NONE``.
        key: The saved key.
        stimulus: A stimulus the part shows.
        texts: What the student reads, nearest first (the part, then its question): they name
            the start vertex, which a drawing does not show.

    Returns:
        True when the key is the only right answer; False when the stimulus cannot be solved.
    """
    try:
        return _CHECKS[kind](key, stimulus, texts)
    except ValueError:
        return False
