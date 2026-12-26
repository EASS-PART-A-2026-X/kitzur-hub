"""The independent key check, on small instances solved by hand."""

import pytest
from kitzur_contracts.final_keys import (
    EdgeListFinalKey,
    FinalFormat,
    FinalKey,
    NumberFinalKey,
    SequenceFinalKey,
)
from kitzur_contracts.stimuli import (
    GraphEdge,
    GraphNode,
    GraphStimulus,
    Stimulus,
    StimulusKind,
    StringStimulus,
    TableStimulus,
    TextStimulus,
)
from kitzur_contracts.templates import SolverKind

from evals.exam_keys import key_is_right

FROM_A = ["הריצו את האלגוריתם החל מהצומת A."]


def _table(rows: list[list[str]], caption: str | None = None) -> TableStimulus:
    """Build a table whose headers do not matter."""
    headers = ["h"] * len(rows[0])
    return TableStimulus(
        id="s", kind=StimulusKind.TABLE, title="t", headers=headers, rows=rows, caption=caption
    )


def _graph(*edges: str, directed: bool = False) -> GraphStimulus:
    """Build a graph from edges written ``"AB 3"`` (or ``"AB"`` without a weight)."""
    split = [(edge[0], edge[1], edge[3:] or None) for edge in edges]
    names = sorted({name for u, v, _ in split for name in (u, v)})
    return GraphStimulus(
        id="s",
        kind=StimulusKind.GRAPH,
        title="t",
        directed=directed,
        nodes=[GraphNode(id=name, label=name) for name in names],
        edges=[GraphEdge(source=u, target=v, weight=weight) for u, v, weight in split],
    )


def _number(value: float) -> NumberFinalKey:
    """Build a number key."""
    return NumberFinalKey(format=FinalFormat.NUMBER, value=value)


def _sequence(items: str) -> SequenceFinalKey:
    """Build a sequence key from one-character items."""
    return SequenceFinalKey(format=FinalFormat.SEQUENCE, items=list(items))


def _edge_list(*edges: str) -> EdgeListFinalKey:
    """Build an edge list key from two-letter edges."""
    pairs = [(edge[0], edge[1]) for edge in edges]
    return EdgeListFinalKey(format=FinalFormat.EDGE_LIST, edges=pairs)


# Items 1 and 2 (weight 5, value 7) are the only best set; item 3 alone is worth 6.
KNAPSACK = _table([["1", "2", "3"], ["2", "3", "4"], ["3", "5", "6"]], "W = 5")
TIED_KNAPSACK = _table([["1", "2", "3"], ["2", "2", "3"]], "W = 2")
# Merges 2+2, 4+4, 8+8 cost 28 over a total of 16.
HUFFMAN = _table([["x", "8"], ["y", "4"], ["z", "2"], ["w", "2"]])
KMP = StringStimulus(id="s", kind=StimulusKind.STRING, title="t", value="ababac")
PRIM = _graph("AB 1", "BC 2", "AC 4", "CD 3")
TIED_PRIM = _graph("AB 1", "AC 1", "BC 2")
THRESHOLD = _graph("AB X", "AC 2", "CB 5", "AD 7", "DB 1")
BRIDGE = _graph("AB X", "BC 1")
WALK = _graph("AB", "AC", "BD", "CD", "CE")
ISLANDS = _graph("AC", "BD")


@pytest.mark.parametrize(
    ("kind", "stimulus", "right", "wrong"),
    [
        (SolverKind.KNAPSACK_01_VALUE, KNAPSACK, _number(7), _number(6)),
        (SolverKind.KNAPSACK_01_ITEMS, KNAPSACK, _sequence("21"), _sequence("3")),
        (SolverKind.HUFFMAN_AVG_BITS, HUFFMAN, _number(1.75), _number(1.76)),
        (SolverKind.KMP_PREFIX, KMP, _sequence("001230"), _sequence("001231")),
        (SolverKind.PRIM_ORDER, PRIM, _edge_list("AB", "CB", "CD"), _edge_list("BC", "AB", "CD")),
        (SolverKind.MST_EDGE_THRESHOLD, THRESHOLD, _number(5), _number(7)),
        (SolverKind.BFS_ORDER, WALK, _sequence("ABCDE"), _sequence("ABDCE")),
        (SolverKind.DFS_ORDER, WALK, _sequence("ABDCE"), _sequence("ABCDE")),
    ],
    ids=lambda value: value if isinstance(value, str) else "",
)
def test_only_the_right_key_passes(
    kind: SolverKind, stimulus: Stimulus, right: FinalKey, wrong: FinalKey
) -> None:
    """Each solver kind accepts the hand-solved answer and rejects a plausible wrong one."""
    assert key_is_right(kind, right, stimulus, FROM_A)
    assert not key_is_right(kind, wrong, stimulus, FROM_A)


@pytest.mark.parametrize(
    ("kind", "stimulus", "key"),
    [
        (SolverKind.KNAPSACK_01_ITEMS, TIED_KNAPSACK, _sequence("1")),
        (SolverKind.PRIM_ORDER, TIED_PRIM, _edge_list("AB", "AC")),
        (SolverKind.MST_EDGE_THRESHOLD, BRIDGE, _number(1)),
        (SolverKind.KNAPSACK_01_VALUE, _table([["1", "2", "3"]]), _number(3)),
        (SolverKind.KNAPSACK_01_VALUE, _table([["1", "two", "3"]], "W = 5"), _number(3)),
        (
            SolverKind.KNAPSACK_01_VALUE,
            TextStimulus(id="s", kind=StimulusKind.TEXT, title="t", body="W = 5"),
            _number(3),
        ),
        (SolverKind.KMP_PREFIX, KNAPSACK, _sequence("0")),
    ],
    ids=["knapsack-tie", "prim-tie", "bridge", "no-capacity", "not-a-number", "text", "wrong-kind"],
)
def test_an_instance_without_one_answer_fails(
    kind: SolverKind, stimulus: Stimulus, key: FinalKey
) -> None:
    """A tie, a bridge or a stimulus of another shape has no key that could be right."""
    assert not key_is_right(kind, key, stimulus, FROM_A)


def test_the_start_comes_from_the_nearest_text() -> None:
    """The part's own text decides the start; without any named vertex no key is right."""
    from_b = _sequence("BADCE")
    assert key_is_right(SolverKind.BFS_ORDER, from_b, WALK, ["החל מהצומת B", *FROM_A])
    assert not key_is_right(SolverKind.BFS_ORDER, from_b, WALK, FROM_A)
    assert not key_is_right(SolverKind.BFS_ORDER, from_b, WALK, ["BFS", ""])


def test_dfs_may_stop_or_go_on_to_unreachable_vertices() -> None:
    """The drawing does not say which, so both orders are right, and a mixed one is not."""
    assert key_is_right(SolverKind.DFS_ORDER, _sequence("AC"), ISLANDS, FROM_A)
    assert key_is_right(SolverKind.DFS_ORDER, _sequence("ACBD"), ISLANDS, FROM_A)
    assert not key_is_right(SolverKind.DFS_ORDER, _sequence("ACDB"), ISLANDS, FROM_A)


def test_a_directed_edge_is_followed_one_way() -> None:
    """BFS on a directed graph never walks an edge backwards."""
    graph = _graph("AB", "CA", "BC", directed=True)
    assert key_is_right(SolverKind.BFS_ORDER, _sequence("ABC"), graph, FROM_A)
    assert not key_is_right(SolverKind.BFS_ORDER, _sequence("ACB"), graph, FROM_A)
