"""Solve a mock exam solver part on its bundle, and compare an AI key with the solver's.

Each solver kind runs the stage 3.6 solver on the bundle and accepts only an instance with one
right answer, so a student is never marked wrong for an equally optimal answer.
"""

import math
from collections.abc import Callable

from kitzur_contracts.final_keys import (
    EdgeListFinalKey,
    ExactStringFinalKey,
    FinalKey,
    NumberFinalKey,
    SequenceFinalKey,
)
from kitzur_contracts.solver_inputs import (
    SOLVER_INPUT_KIND,
    BfsSolverInput,
    DfsSolverInput,
    HuffmanSolverInput,
    KmpSolverInput,
    KnapsackSolverInput,
    MstThresholdSolverInput,
    PrimSolverInput,
    SolverInput,
)
from kitzur_contracts.templates import SolverKind

from app import messages
from app.exam_stimuli import ExamSolverError
from app.final_answers import DASH, match_edge_list, match_exact_string, match_sequence
from app.solvers.huffman import HuffmanTieRule, solve_huffman
from app.solvers.kmp import solve_kmp_prefix
from app.solvers.knapsack import KnapsackResult, solve_knapsack_01
from app.solvers.mst import solve_mst_edge_threshold, solve_prim
from app.solvers.traversal import solve_bfs, solve_dfs
from app.solvers.types import (
    AdjacencyGraph,
    HuffmanSymbol,
    KnapsackItem,
    SolverInputError,
    WeightedEdge,
    WeightedGraph,
)

# Two number keys closer than this are the same answer, even when both have zero tolerance.
KEY_MATCH_TOLERANCE = 1e-6
# How a proposed key's items are typed when it is graded as an answer against the solver's key.
ITEM_JOIN = ", "


def _bundle[B: SolverInput](solver: SolverKind, bundle: SolverInput, model: type[B]) -> B:
    """Return the bundle as the instance type the solver needs.

    Raises:
        ExamSolverError: The bundle holds another kind of instance.
    """
    if not isinstance(bundle, model):
        raise ExamSolverError(
            messages.SOLVER_WRONG_BUNDLE.format(
                solver=solver, expected=SOLVER_INPUT_KIND[solver], got=bundle.kind
            )
        )
    return bundle


def _knapsack(bundle: SolverInput) -> KnapsackResult:
    """Solve a knapsack bundle (shared by the value and the items parts)."""
    instance = _bundle(SolverKind.KNAPSACK_01_VALUE, bundle, KnapsackSolverInput)
    items = [KnapsackItem(id=i.id, weight=i.weight, value=i.value) for i in instance.items]
    return solve_knapsack_01(items, instance.capacity)


def _weighted(bundle: PrimSolverInput | MstThresholdSolverInput) -> WeightedGraph:
    """Convert a weighted bundle to the solvers' graph."""
    edges = [WeightedEdge(u=e.u, v=e.v, weight=e.weight) for e in bundle.edges]
    return WeightedGraph(nodes=bundle.nodes, edges=edges)


def _adjacency(bundle: BfsSolverInput | DfsSolverInput) -> AdjacencyGraph:
    """Convert a traversal bundle to the solvers' graph."""
    return AdjacencyGraph(nodes=bundle.nodes, neighbors=bundle.adjacency, directed=bundle.directed)


def _unique[K](solver: SolverKind, key: K | None, tie_broken: bool) -> K:
    """Return a key that is the only right answer.

    Developer note: a tie means another answer is just as right, so a student who wrote it
    would be marked wrong. The question is rejected and regenerated instead.

    Raises:
        ExamSolverError: The instance has no answer or more than one.
    """
    if tie_broken:
        raise ExamSolverError(messages.SOLVER_TIE.format(solver=solver))
    if key is None:
        raise ExamSolverError(messages.SOLVER_NO_ANSWER.format(solver=solver))
    return key


def _knapsack_value(bundle: SolverInput) -> FinalKey:
    """The best knapsack value; a tie between sets does not change it."""
    return _knapsack(bundle).max_value_key()


def _knapsack_items(bundle: SolverInput) -> FinalKey:
    """The one optimal knapsack set."""
    result = _knapsack(bundle)
    return _unique(SolverKind.KNAPSACK_01_ITEMS, result.chosen_key(), result.tie_broken)


def _kmp(bundle: SolverInput) -> FinalKey:
    """The prefix function of a pattern."""
    instance = _bundle(SolverKind.KMP_PREFIX, bundle, KmpSolverInput)
    return solve_kmp_prefix(instance.pattern).sequence_key()


def _prim(bundle: SolverInput) -> FinalKey:
    """The one order in which Prim adds edges."""
    instance = _bundle(SolverKind.PRIM_ORDER, bundle, PrimSolverInput)
    result = solve_prim(_weighted(instance), instance.start)
    return _unique(SolverKind.PRIM_ORDER, result.edge_key(), result.tie_broken)


def _threshold(bundle: SolverInput) -> FinalKey:
    """The weight below which the variable edge is in every MST."""
    solver = SolverKind.MST_EDGE_THRESHOLD
    instance = _bundle(solver, bundle, MstThresholdSolverInput)
    result = solve_mst_edge_threshold(
        _weighted(instance), instance.variable_u, instance.variable_v, instance.variable_label
    )
    if result.is_bridge:
        raise ExamSolverError(messages.SOLVER_BRIDGE.format(solver=solver))
    return _unique(solver, result.threshold_key(), tie_broken=False)


def _huffman(bundle: SolverInput) -> FinalKey:
    """The average bits per symbol of the one Huffman tree the tie rule never decided."""
    instance = _bundle(SolverKind.HUFFMAN_AVG_BITS, bundle, HuffmanSolverInput)
    symbols = [HuffmanSymbol(symbol=s.symbol, frequency=s.frequency) for s in instance.symbols]
    result = solve_huffman(symbols, HuffmanTieRule(instance.tie_rule))
    return _unique(SolverKind.HUFFMAN_AVG_BITS, result.average_bits_key(), result.tie_broken)


def _bfs(bundle: SolverInput) -> FinalKey:
    """The BFS visit order."""
    instance = _bundle(SolverKind.BFS_ORDER, bundle, BfsSolverInput)
    return solve_bfs(_adjacency(instance), instance.start).visit_key()


def _dfs(bundle: SolverInput) -> FinalKey:
    """The DFS discovery order."""
    instance = _bundle(SolverKind.DFS_ORDER, bundle, DfsSolverInput)
    result = solve_dfs(_adjacency(instance), instance.start, visit_all=instance.visit_all)
    return result.discovery_key()


_SOLVERS: dict[SolverKind, Callable[[SolverInput], FinalKey]] = {
    SolverKind.KNAPSACK_01_VALUE: _knapsack_value,
    SolverKind.KNAPSACK_01_ITEMS: _knapsack_items,
    SolverKind.KMP_PREFIX: _kmp,
    SolverKind.PRIM_ORDER: _prim,
    SolverKind.MST_EDGE_THRESHOLD: _threshold,
    SolverKind.HUFFMAN_AVG_BITS: _huffman,
    SolverKind.BFS_ORDER: _bfs,
    SolverKind.DFS_ORDER: _dfs,
}


def solve_part(solver_kind: SolverKind, solver_input: SolverInput) -> FinalKey:
    """Compute the one right key of a solver part.

    Args:
        solver_kind: The part's solver; never ``SolverKind.NONE``.
        solver_input: The instance the part is solved on.

    Returns:
        The solver's key.

    Raises:
        ExamSolverError: The bundle is the wrong kind or malformed, or the instance has no
            unique answer (a tie, an empty answer or a bridge).
    """
    try:
        return _SOLVERS[solver_kind](solver_input)
    except SolverInputError as error:
        raise ExamSolverError(
            messages.SOLVER_REJECTED_INPUT.format(solver=solver_kind, reason=error)
        ) from error


def keys_agree(expected: FinalKey, proposed: FinalKey) -> bool:
    """Return whether a proposed key gives the same answer as the expected one.

    Developer note: apart from numbers, the proposed key is typed out and graded against the
    expected key, so "agree" means exactly "a student writing it would be marked right". Its
    items cannot hold a separator (the key formats forbid them), so the typed text reads back.

    Args:
        expected: The solver's key, whose rules (order, case, direction) apply.
        proposed: The AI's key.

    Returns:
        True when both are the same format and the same answer.
    """
    part_id = ""
    match expected, proposed:
        case NumberFinalKey(), NumberFinalKey():
            tolerance = max(expected.tolerance, proposed.tolerance, KEY_MATCH_TOLERANCE)
            return math.isclose(expected.value, proposed.value, abs_tol=tolerance)
        case SequenceFinalKey(), SequenceFinalKey():
            return match_sequence(part_id, ITEM_JOIN.join(proposed.items), expected)
        case EdgeListFinalKey(), EdgeListFinalKey():
            typed = ITEM_JOIN.join(f"{u}{DASH}{v}" for u, v in proposed.edges)
            return match_edge_list(part_id, typed, expected)
        case ExactStringFinalKey(), ExactStringFinalKey():
            return match_exact_string(part_id, proposed.value, expected)
    return False
