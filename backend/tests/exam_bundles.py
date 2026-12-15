"""Sample solver bundles for the mock exam solver tests."""

from typing import Any


def knapsack_items(*rows: tuple[str, int, int]) -> list[dict[str, Any]]:
    """Build knapsack items from ``(id, weight, value)`` rows."""
    return [{"id": i, "weight": w, "value": v} for i, w, v in rows]


def weighted_edges(*rows: tuple[str, str, float]) -> list[dict[str, Any]]:
    """Build weighted edges from ``(u, v, weight)`` rows."""
    return [{"u": u, "v": v, "weight": w} for u, v, w in rows]


COLUMNS = {"title": "T", "item_col": "i", "weight_col": "w", "value_col": "v"}
KNAPSACK = {
    "kind": "knapsack_01",
    "items": knapsack_items(("A", 2, 3), ("B", 3, 4), ("C", 4, 5), ("D", 5, 6)),
    "capacity": 5,
    **COLUMNS,
}
KNAPSACK_TIE = {
    "kind": "knapsack_01",
    "items": knapsack_items(("A", 1, 1), ("B", 1, 1)),
    "capacity": 1,
    **COLUMNS,
}
NODES = ["A", "B", "C", "D"]
PRIM = {
    "kind": "prim",
    "nodes": NODES,
    "edges": weighted_edges(("A", "B", 1), ("B", "C", 2), ("A", "C", 3), ("C", "D", 4)),
    "start": "A",
    "title": "G",
}
THRESHOLD = {
    "kind": "mst_threshold",
    "nodes": ["A", "B", "C"],
    "edges": weighted_edges(("A", "B", 1), ("B", "C", 2)),
    "variable_u": "A",
    "variable_v": "C",
    "title": "G",
}
HUFFMAN = {
    "kind": "huffman",
    "symbols": [{"symbol": s, "frequency": f} for s, f in (("a", 5), ("b", 2), ("c", 1))],
    "title": "T",
    "symbol_col": "s",
    "freq_col": "f",
}
ADJ = {"A": ["B", "C"], "B": ["A", "D"], "C": ["A"], "D": ["B"]}
BFS = {"kind": "bfs", "nodes": [*NODES, "E"], "adjacency": ADJ, "start": "A", "title": "G"}
DFS = {**BFS, "kind": "dfs"}
