"""Solver inputs of mock exam questions (stage 3.8a): one instance, the stimulus and the key.

The AI writes an instance once as a solver input. The backend draws the stimulus from it and
runs the stage 3.6 solver on it, so the picture the student sees and the key cannot drift apart.
"""

from enum import StrEnum
from typing import Annotated, Literal

from pydantic import BaseModel, Field

from kitzur_contracts.limits import (
    EDGE_WEIGHT_MAX,
    GRAPH_EDGES_MAX,
    GRAPH_NODES_MAX,
    HUFFMAN_SYMBOLS_MIN,
    SOLVER_CAPACITY_MAX,
    SOLVER_ITEM_NUMBER_MAX,
    STIMULUS_TITLE_MAX,
    STRING_LABEL_MAX,
    STRING_VALUE_MAX,
    TABLE_CELL_MAX,
    TABLE_ROWS_MAX,
)
from kitzur_contracts.stimuli import FORBID, ShortId
from kitzur_contracts.templates import SolverKind

Title = Annotated[str, Field(min_length=1, max_length=STIMULUS_TITLE_MAX)]
Column = Annotated[str, Field(min_length=1, max_length=TABLE_CELL_MAX)]
Nodes = Annotated[list[ShortId], Field(min_length=1, max_length=GRAPH_NODES_MAX)]
Adjacency = Annotated[
    dict[ShortId, Annotated[list[ShortId], Field(max_length=GRAPH_NODES_MAX)]],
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
    """Which of two equal-weight subtrees leaves the queue first.

    Mirrors ``HuffmanTieRule`` in ``backend/app/solvers/huffman.py``; a backend test fails on drift.
    """

    LEXICOGRAPHIC = "lexicographic"
    OLDEST_FIRST = "oldest_first"


class KnapsackItemSpec(BaseModel):
    """One knapsack item: a table row."""

    model_config = FORBID

    id: ShortId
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
    pattern: str = Field(min_length=1, max_length=STRING_VALUE_MAX)
    title: Title
    label: str | None = Field(default=None, min_length=1, max_length=STRING_LABEL_MAX)


class WeightedEdgeSpec(BaseModel):
    """An undirected edge with a fixed weight."""

    model_config = FORBID

    u: ShortId
    v: ShortId
    weight: float = Field(allow_inf_nan=False)


class PrimSolverInput(BaseModel):
    """A weighted undirected graph and the vertex Prim's algorithm starts from."""

    model_config = FORBID

    kind: Literal[SolverInputKind.PRIM]
    nodes: Nodes
    edges: list[WeightedEdgeSpec] = Field(min_length=1, max_length=GRAPH_EDGES_MAX)
    start: ShortId
    title: Title


class MstThresholdSolverInput(BaseModel):
    """A weighted undirected graph plus one edge whose weight is the variable ``variable_label``."""

    model_config = FORBID

    kind: Literal[SolverInputKind.MST_THRESHOLD]
    nodes: Nodes
    edges: list[WeightedEdgeSpec] = Field(max_length=GRAPH_EDGES_MAX)
    variable_u: ShortId
    variable_v: ShortId
    variable_label: str = Field(
        default=DEFAULT_VARIABLE_LABEL, min_length=1, max_length=EDGE_WEIGHT_MAX
    )
    title: Title


class HuffmanSymbolSpec(BaseModel):
    """One symbol and its frequency (a count or a probability)."""

    model_config = FORBID

    symbol: ShortId
    frequency: float = Field(gt=0, allow_inf_nan=False)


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


class BfsSolverInput(BaseModel):
    """A graph as ordered neighbour lists and the vertex BFS starts from."""

    model_config = FORBID

    kind: Literal[SolverInputKind.BFS]
    nodes: Nodes
    adjacency: Adjacency
    directed: bool = False
    start: ShortId
    title: Title


class DfsSolverInput(BaseModel):
    """A graph as ordered neighbour lists, the start vertex and whether to visit every vertex."""

    model_config = FORBID

    kind: Literal[SolverInputKind.DFS]
    nodes: Nodes
    adjacency: Adjacency
    directed: bool = False
    start: ShortId
    visit_all: bool = False
    title: Title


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
