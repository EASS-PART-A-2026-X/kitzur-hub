"""Solver inputs of mock exam questions (stage 3.8a): one instance, the stimulus and the key.

The AI writes an instance once as a solver input. The backend draws the stimulus from it and
runs the stage 3.6 solver on it, so the picture the student sees and the key cannot drift apart.
"""

from enum import StrEnum
from typing import Annotated, Literal, Self

from pydantic import BaseModel, Field, model_validator

from kitzur_contracts import messages
from kitzur_contracts.final_keys import EDGE_NODE_PATTERN, SEQUENCE_ITEM_PATTERN
from kitzur_contracts.limits import (
    EDGE_WEIGHT_MAX,
    GRAPH_EDGES_MAX,
    GRAPH_NODES_MAX,
    HUFFMAN_SYMBOLS_MIN,
    SHORT_ID_MAX,
    SOLVER_CAPACITY_MAX,
    SOLVER_FREQUENCY_MAX,
    SOLVER_FREQUENCY_MIN,
    SOLVER_ITEM_NUMBER_MAX,
    SOLVER_KMP_PATTERN_MAX,
    SOLVER_MST_FIXED_EDGES_MAX,
    SOLVER_WEIGHT_MAX,
    STIMULUS_TITLE_MAX,
    STRING_LABEL_MAX,
    TABLE_CELL_MAX,
    TABLE_ROWS_MAX,
)
from kitzur_contracts.stimuli import FORBID
from kitzur_contracts.templates import SolverKind

# Solver keys name graph nodes in edge lists and sequences, and items and symbols in sequences,
# so an id holding a separator the key parser splits on could never be matched.
SolverNodeId = Annotated[
    str, Field(min_length=1, max_length=SHORT_ID_MAX, pattern=EDGE_NODE_PATTERN)
]
SolverItemId = Annotated[
    str, Field(min_length=1, max_length=SHORT_ID_MAX, pattern=SEQUENCE_ITEM_PATTERN)
]
Title = Annotated[str, Field(min_length=1, max_length=STIMULUS_TITLE_MAX)]
Column = Annotated[str, Field(min_length=1, max_length=TABLE_CELL_MAX)]
Nodes = Annotated[list[SolverNodeId], Field(min_length=1, max_length=GRAPH_NODES_MAX)]
Adjacency = Annotated[
    dict[SolverNodeId, Annotated[list[SolverNodeId], Field(max_length=GRAPH_NODES_MAX)]],
    Field(max_length=GRAPH_NODES_MAX),
]
ItemNumber = Annotated[int, Field(le=SOLVER_ITEM_NUMBER_MAX)]
# The name of the variable edge weight, as the exam writes it.
DEFAULT_VARIABLE_LABEL = "X"


class SolverInputKind(StrEnum):
    """Which instance a solver input holds; one instance can serve several solver kinds."""

    KNAPSACK_01 = "knapsack_01"
    KMP_PREFIX = "kmp_prefix"
    PRIM = "prim"
    MST_THRESHOLD = "mst_threshold"
    HUFFMAN = "huffman"
    BFS = "bfs"
    DFS = "dfs"


class HuffmanTieRule(StrEnum):
    """Which of two equal-weight subtrees leaves the queue first."""

    LEXICOGRAPHIC = "lexicographic"
    OLDEST_FIRST = "oldest_first"


class KnapsackItemSpec(BaseModel):
    """One knapsack item: a table row."""

    model_config = FORBID

    id: SolverItemId
    weight: ItemNumber = Field(ge=1)
    value: ItemNumber = Field(ge=0)


class KnapsackSolverInput(BaseModel):
    """A 0/1 knapsack instance, drawn as a table with the capacity in its caption."""

    model_config = FORBID

    kind: Literal[SolverInputKind.KNAPSACK_01]
    items: list[KnapsackItemSpec] = Field(min_length=1, max_length=TABLE_ROWS_MAX)
    capacity: int = Field(ge=1, le=SOLVER_CAPACITY_MAX)
    title: Title
    item_col: Column
    weight_col: Column
    value_col: Column


class KmpSolverInput(BaseModel):
    """A KMP pattern, drawn as an indexed string."""

    model_config = FORBID

    kind: Literal[SolverInputKind.KMP_PREFIX]
    pattern: str = Field(min_length=1, max_length=SOLVER_KMP_PATTERN_MAX)
    title: Title
    label: str | None = Field(default=None, min_length=1, max_length=STRING_LABEL_MAX)


class WeightedEdgeSpec(BaseModel):
    """An undirected edge with a fixed weight."""

    model_config = FORBID

    u: SolverNodeId
    v: SolverNodeId
    weight: float = Field(ge=-SOLVER_WEIGHT_MAX, le=SOLVER_WEIGHT_MAX, allow_inf_nan=False)


class PrimSolverInput(BaseModel):
    """A weighted undirected graph and the vertex Prim's algorithm starts from."""

    model_config = FORBID

    kind: Literal[SolverInputKind.PRIM]
    nodes: Nodes
    edges: list[WeightedEdgeSpec] = Field(min_length=1, max_length=GRAPH_EDGES_MAX)
    start: SolverNodeId
    title: Title


class MstThresholdSolverInput(BaseModel):
    """A weighted undirected graph plus one edge whose weight is the variable ``variable_label``."""

    model_config = FORBID

    kind: Literal[SolverInputKind.MST_THRESHOLD]
    nodes: Nodes
    edges: list[WeightedEdgeSpec] = Field(max_length=SOLVER_MST_FIXED_EDGES_MAX)
    variable_u: SolverNodeId
    variable_v: SolverNodeId
    variable_label: str = Field(
        default=DEFAULT_VARIABLE_LABEL, min_length=1, max_length=EDGE_WEIGHT_MAX
    )
    title: Title


class HuffmanSymbolSpec(BaseModel):
    """One symbol and its frequency (a count or a probability)."""

    model_config = FORBID

    symbol: SolverItemId
    frequency: float = Field(ge=SOLVER_FREQUENCY_MIN, le=SOLVER_FREQUENCY_MAX, allow_inf_nan=False)


class HuffmanSolverInput(BaseModel):
    """A Huffman alphabet, drawn as a symbol and frequency table."""

    model_config = FORBID

    kind: Literal[SolverInputKind.HUFFMAN]
    symbols: list[HuffmanSymbolSpec] = Field(
        min_length=HUFFMAN_SYMBOLS_MIN, max_length=TABLE_ROWS_MAX
    )
    tie_rule: HuffmanTieRule = HuffmanTieRule.LEXICOGRAPHIC
    title: Title
    symbol_col: Column
    freq_col: Column


def check_edge_count(adjacency: dict[str, list[str]], directed: bool) -> None:
    """Check that neighbour lists hold no more edges than a graph stimulus can draw.

    Developer note: an undirected edge appears in both neighbour lists but is drawn once, so it
    is counted as the unordered pair; a directed edge is its ordered pair.

    Args:
        adjacency: Ordered neighbour lists by node.
        directed: Whether the edges are directed.

    Raises:
        ValueError: The graph has more than ``GRAPH_EDGES_MAX`` edges.
    """
    edges = {
        (u, v) if directed else frozenset((u, v))
        for u, neighbours in adjacency.items()
        for v in neighbours
    }
    if len(edges) > GRAPH_EDGES_MAX:
        raise ValueError(
            messages.TOO_MANY_GRAPH_EDGES.format(limit=GRAPH_EDGES_MAX, count=len(edges))
        )


class BfsSolverInput(BaseModel):
    """A graph as ordered neighbour lists and the vertex BFS starts from."""

    model_config = FORBID

    kind: Literal[SolverInputKind.BFS]
    nodes: Nodes
    adjacency: Adjacency
    directed: bool = False
    start: SolverNodeId
    title: Title

    @model_validator(mode="after")
    def edges_fit_drawing(self) -> Self:
        """The graph has at most ``GRAPH_EDGES_MAX`` edges (``ValueError`` otherwise)."""
        check_edge_count(self.adjacency, self.directed)
        return self


class DfsSolverInput(BaseModel):
    """A graph as ordered neighbour lists, the start vertex and whether to visit every vertex."""

    model_config = FORBID

    kind: Literal[SolverInputKind.DFS]
    nodes: Nodes
    adjacency: Adjacency
    directed: bool = False
    start: SolverNodeId
    visit_all: bool = False
    title: Title

    @model_validator(mode="after")
    def edges_fit_drawing(self) -> Self:
        """The graph has at most ``GRAPH_EDGES_MAX`` edges (``ValueError`` otherwise)."""
        check_edge_count(self.adjacency, self.directed)
        return self


SolverInput = Annotated[
    KnapsackSolverInput
    | KmpSolverInput
    | PrimSolverInput
    | MstThresholdSolverInput
    | HuffmanSolverInput
    | BfsSolverInput
    | DfsSolverInput,
    Field(discriminator="kind"),
]

# The instance each solver kind runs on; both knapsack kinds share one instance.
SOLVER_INPUT_KIND: dict[SolverKind, SolverInputKind] = {
    SolverKind.KNAPSACK_01_VALUE: SolverInputKind.KNAPSACK_01,
    SolverKind.KNAPSACK_01_ITEMS: SolverInputKind.KNAPSACK_01,
    SolverKind.KMP_PREFIX: SolverInputKind.KMP_PREFIX,
    SolverKind.PRIM_ORDER: SolverInputKind.PRIM,
    SolverKind.MST_EDGE_THRESHOLD: SolverInputKind.MST_THRESHOLD,
    SolverKind.HUFFMAN_AVG_BITS: SolverInputKind.HUFFMAN,
    SolverKind.BFS_ORDER: SolverInputKind.BFS,
    SolverKind.DFS_ORDER: SolverInputKind.DFS,
}
