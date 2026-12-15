"""Solver results export the stage 3.5 ``final`` keys from ``kitzur_contracts.final_keys``."""

import math

import pytest
from kitzur_contracts.final_keys import (
    EdgeListFinalKey,
    ExactStringFinalKey,
    FinalKey,
    NumberFinalKey,
    SequenceFinalKey,
)
from pydantic import BaseModel, TypeAdapter

from app.solvers.huffman import solve_huffman
from app.solvers.kmp import solve_kmp_prefix
from app.solvers.knapsack import solve_knapsack_01
from app.solvers.mst import solve_mst_edge_threshold, solve_prim
from app.solvers.traversal import solve_bfs, solve_dfs
from app.solvers.types import (
    AdjacencyGraph,
    HuffmanSymbol,
    KnapsackItem,
    SolverInputError,
    WeightedEdge,
    WeightedGraph,
    solver_key,
)

FINAL_KEY = TypeAdapter(FinalKey)
CONTRACT_KEYS = NumberFinalKey | SequenceFinalKey | EdgeListFinalKey | ExactStringFinalKey
# A dash splits a typed edge, so the contract refuses it in a node name.
DASHED_NODE = "a-b"


def _weighted(nodes: str, *edges: tuple[str, str, float]) -> WeightedGraph:
    """An undirected weighted graph over single-letter nodes."""
    return WeightedGraph(
        nodes=list(nodes), edges=[WeightedEdge(u=u, v=v, weight=w) for u, v, w in edges]
    )


def _keys() -> list[BaseModel | None]:
    """One key from every solver key method, on small instances."""
    knapsack = solve_knapsack_01([KnapsackItem(id="x", weight=1, value=2)], capacity=1)
    huffman = solve_huffman(
        [HuffmanSymbol(symbol="a", frequency=0.5), HuffmanSymbol(symbol="b", frequency=0.5)]
    )
    path = AdjacencyGraph(nodes=["a", "b"], neighbors={"a": ["b"]}, directed=True)
    triangle = _weighted("abc", ("a", "b", 1), ("b", "c", 2), ("a", "c", 3))
    prim = solve_prim(triangle, "a")
    threshold = solve_mst_edge_threshold(triangle, "a", "c")
    dfs = solve_dfs(path, "a")
    return [
        knapsack.max_value_key(),
        knapsack.chosen_key(),
        solve_kmp_prefix("abab").sequence_key(),
        huffman.encoding_key("ab"),
        huffman.code_key("a"),
        huffman.weighted_path_length_key(),
        huffman.average_bits_key(),
        solve_bfs(path, "a").visit_key(),
        solve_bfs(path, "a").tree_edge_key(),
        dfs.discovery_key(),
        dfs.finish_key(),
        dfs.tree_edge_key(),
        prim.edge_key(),
        prim.vertex_key(),
        prim.total_weight_key(),
        threshold.threshold_key(),
        threshold.every_mst_key(),
        threshold.some_mst_key(),
    ]


@pytest.mark.parametrize("key", _keys())
def test_solver_keys_are_contract_final_keys(key: BaseModel | None) -> None:
    """Every solver key is a contract model that round-trips through ``FinalKey`` unchanged."""
    assert key is not None
    assert isinstance(key, CONTRACT_KEYS)
    assert FINAL_KEY.validate_python(key.model_dump(mode="json")) == key


def test_solver_key_turns_a_bound_breach_into_a_solver_error() -> None:
    """An answer the key cannot hold is a solver error, not a raw validation error."""
    with pytest.raises(SolverInputError):
        solver_key(SequenceFinalKey, items=[])
    with pytest.raises(SolverInputError):
        solver_key(NumberFinalKey, value=math.inf)
    with pytest.raises(SolverInputError):
        solver_key(EdgeListFinalKey, edges=[("a", "b" * 21)])


def test_a_node_name_the_contract_refuses_is_a_solver_error() -> None:
    """A dashed node passes the solver input checks but not the edge key: a solver error."""
    graph = AdjacencyGraph(nodes=["a", DASHED_NODE], neighbors={"a": [DASHED_NODE]}, directed=True)
    with pytest.raises(SolverInputError):
        solve_bfs(graph, "a").tree_edge_key()
