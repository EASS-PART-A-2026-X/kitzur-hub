"""Draw a mock exam question's solver bundle as the stimulus the student sees (stage 3.8a).

The stimulus is built from the same instance the solver runs on, so the table or graph on the
page and the answer key can never disagree.
"""

import re

from kitzur_contracts.solver_inputs import (
    BfsSolverInput,
    DfsSolverInput,
    HuffmanSolverInput,
    KmpSolverInput,
    KnapsackSolverInput,
    MstThresholdSolverInput,
    PrimSolverInput,
    SolverInput,
    WeightedEdgeSpec,
)
from kitzur_contracts.stimuli import (
    GraphEdge,
    GraphNode,
    GraphStimulus,
    StimulusKind,
    StringStimulus,
    TableStimulus,
)
from pydantic import ValidationError

from app import messages
from app.solvers.validation import format_number

CAPACITY_CAPTION = "W = {capacity}"
# Splits a name into text and number runs; the numbers always land at the odd positions.
NUMBER_RUNS = re.compile(r"(\d+)")

type BuiltStimulus = TableStimulus | GraphStimulus | StringStimulus


class ExamSolverError(ValueError):
    """Raised when a generated question's solver bundle or solver part does not verify.

    Attributes:
        reason: What is wrong, worded as feedback the generator can act on.
    """

    def __init__(self, reason: str) -> None:
        """Keep the reason.

        Args:
            reason: What is wrong.
        """
        super().__init__(reason)
        self.reason = reason


def build_stimulus(stimulus_id: str, solver_input: SolverInput) -> BuiltStimulus:
    """Draw one solver bundle as a stimulus with the bundle's id.

    Args:
        stimulus_id: The bundle's id, which parts refer to.
        solver_input: The instance.

    Returns:
        A table (knapsack, Huffman), an indexed string (KMP) or a graph (the rest).

    Raises:
        ExamSolverError: The instance cannot be drawn (a self-loop, an edge to an unknown node,
            or neighbours or restart nodes out of natural order).
    """
    try:
        match solver_input:
            case KnapsackSolverInput():
                return _knapsack_table(stimulus_id, solver_input)
            case HuffmanSolverInput():
                return _huffman_table(stimulus_id, solver_input)
            case KmpSolverInput():
                return StringStimulus(
                    id=stimulus_id,
                    kind=StimulusKind.STRING,
                    title=solver_input.title,
                    value=solver_input.pattern,
                    label=solver_input.label,
                    indexed=True,
                )
            case PrimSolverInput():
                edges = [_weighted_edge(edge) for edge in solver_input.edges]
                return _graph(stimulus_id, solver_input.title, solver_input.nodes, edges)
            case MstThresholdSolverInput():
                return _threshold_graph(stimulus_id, solver_input)
            case BfsSolverInput() | DfsSolverInput():
                drawn = _adjacency_edges(stimulus_id, solver_input)
                title, nodes, directed = (
                    solver_input.title,
                    solver_input.nodes,
                    solver_input.directed,
                )
                return _graph(stimulus_id, title, nodes, drawn, directed)
    except ValidationError as error:
        reason = error.errors()[0]["msg"]
        raise ExamSolverError(
            messages.STIMULUS_INVALID.format(bundle=stimulus_id, reason=reason)
        ) from error


def _knapsack_table(stimulus_id: str, bundle: KnapsackSolverInput) -> TableStimulus:
    """Draw a knapsack instance as an item, weight and value table with the capacity below."""
    return TableStimulus(
        id=stimulus_id,
        kind=StimulusKind.TABLE,
        title=bundle.title,
        headers=[bundle.item_col, bundle.weight_col, bundle.value_col],
        rows=[[item.id, str(item.weight), str(item.value)] for item in bundle.items],
        caption=CAPACITY_CAPTION.format(capacity=bundle.capacity),
    )


def _huffman_table(stimulus_id: str, bundle: HuffmanSolverInput) -> TableStimulus:
    """Draw a Huffman alphabet as a symbol and frequency table."""
    return TableStimulus(
        id=stimulus_id,
        kind=StimulusKind.TABLE,
        title=bundle.title,
        headers=[bundle.symbol_col, bundle.freq_col],
        rows=[[s.symbol, format_number(s.frequency)] for s in bundle.symbols],
    )


def _weighted_edge(edge: WeightedEdgeSpec) -> GraphEdge:
    """Draw a fixed-weight edge, its weight written as a student writes it (``5``, not ``5.0``)."""
    return GraphEdge(source=edge.u, target=edge.v, weight=format_number(edge.weight))


def _graph(
    stimulus_id: str, title: str, nodes: list[str], edges: list[GraphEdge], directed: bool = False
) -> GraphStimulus:
    """Build a graph stimulus whose node labels are the node ids."""
    return GraphStimulus(
        id=stimulus_id,
        kind=StimulusKind.GRAPH,
        title=title,
        directed=directed,
        nodes=[GraphNode(id=node, label=node) for node in nodes],
        edges=edges,
    )


def _threshold_graph(stimulus_id: str, bundle: MstThresholdSolverInput) -> GraphStimulus:
    """Draw the fixed edges and the variable edge, which replaces any fixed edge on its ends.

    Developer note: the solver ignores a fixed ``u``-``v`` edge (that edge is the variable one),
    so the drawing leaves it out too and shows only the variable label there.
    """
    pair = {bundle.variable_u, bundle.variable_v}
    edges = [_weighted_edge(edge) for edge in bundle.edges if {edge.u, edge.v} != pair]
    variable = GraphEdge(
        source=bundle.variable_u, target=bundle.variable_v, weight=bundle.variable_label
    )
    return _graph(stimulus_id, bundle.title, bundle.nodes, [*edges, variable])


def natural_order(name: str) -> tuple[list[str | int], str]:
    """Return a sort key for the order a student assumes: ``2`` before ``10``, ``a`` before ``B``.

    Args:
        name: A node name.

    Returns:
        The name's case-folded text runs and number values, then the name itself to settle ties.
    """
    runs = NUMBER_RUNS.split(name.casefold())
    return [int(run) if index % 2 else run for index, run in enumerate(runs)], name


def _adjacency_edges(stimulus_id: str, bundle: BfsSolverInput | DfsSolverInput) -> list[GraphEdge]:
    """List each edge of an adjacency graph once, in first-seen order.

    Developer note: an undirected graph lists every edge in both neighbour lists, so ``{u, v}``
    is drawn once; a directed one keeps ``u -> v`` and ``v -> u`` apart. BFS and DFS visit
    neighbours in list order, which a drawing cannot show, so every list must be in natural
    order: the one a student assumes when reading the graph. The same holds for ``nodes`` when a
    DFS restarts from them.

    Raises:
        ExamSolverError: A neighbour list holds its own node or is out of order, or a DFS that
            visits every node lists its nodes out of order.
    """
    restarts = isinstance(bundle, DfsSolverInput) and bundle.visit_all
    if restarts and bundle.nodes != sorted(bundle.nodes, key=natural_order):
        raise ExamSolverError(messages.STIMULUS_UNSORTED_NODES.format(bundle=stimulus_id))
    seen: set[tuple[str, str] | frozenset[str]] = set()
    edges: list[GraphEdge] = []
    for source, neighbors in bundle.adjacency.items():
        if neighbors != sorted(neighbors, key=natural_order):
            raise ExamSolverError(
                messages.STIMULUS_UNSORTED_NEIGHBORS.format(bundle=stimulus_id, node=source)
            )
        for target in neighbors:
            if source == target:
                raise ExamSolverError(
                    messages.STIMULUS_SELF_LOOP.format(bundle=stimulus_id, node=source)
                )
            pair = (source, target) if bundle.directed else frozenset((source, target))
            if pair not in seen:
                seen.add(pair)
                edges.append(GraphEdge(source=source, target=target))
    return edges
