"""BFS and DFS trees that follow the neighbour order the caller gives."""

from collections import deque
from dataclasses import dataclass

from kitzur_contracts.final_keys import EdgeListFinalKey, SequenceFinalKey

from app import messages
from app.solvers.dfs import DfsResult, run_dfs
from app.solvers.limits import GRAPH_EDGES_MAX
from app.solvers.types import AdjacencyGraph, SolverInputError, solver_key
from app.solvers.validation import require_at_most, require_nodes, require_vertex


@dataclass(frozen=True)
class BfsResult:
    """A breadth-first search from one start vertex.

    Attributes:
        visit_order: Vertices in the order they were discovered.
        distances: Edge count from the start, for each reached vertex.
        parents: Each reached vertex's BFS-tree parent; None for the start.
        tree_edges: ``(parent, child)`` edges in discovery order.
        levels: Vertices grouped by distance, each level in discovery order.
        directed: Whether the graph was directed.
    """

    visit_order: list[str]
    distances: dict[str, int]
    parents: dict[str, str | None]
    tree_edges: list[tuple[str, str]]
    levels: list[list[str]]
    directed: bool

    def visit_key(self) -> SequenceFinalKey:
        """Return the visit order as an ordered sequence key."""
        return solver_key(SequenceFinalKey, items=self.visit_order, ordered=True)

    def tree_edge_key(self) -> EdgeListFinalKey | None:
        """Return the tree edges as an ordered edge-list key, or None when the start is alone."""
        if not self.tree_edges:
            return None
        return solver_key(
            EdgeListFinalKey, edges=self.tree_edges, ordered=True, directed=self.directed
        )


def _checked_neighbors(graph: AdjacencyGraph) -> dict[str, list[str]]:
    """Validate an adjacency graph and give every node a neighbour list.

    Args:
        graph: The graph.

    Returns:
        Each node's neighbours in the given order (empty when not listed).

    Raises:
        SolverInputError: If the graph is too large, a node is empty, too long or repeated, a
            list names an unknown vertex or repeats a neighbour, or an undirected graph lists an
            edge in one direction only.
    """
    require_nodes(graph.nodes)
    neighbors = {node: list(graph.neighbors.get(node, [])) for node in graph.nodes}
    for node in graph.neighbors:
        require_vertex(neighbors, node)
    for node, listed in neighbors.items():
        _require_listed_once(neighbors, node, listed)
    if not graph.directed:
        _require_symmetric(neighbors)
    edges = {
        (u, v) if graph.directed else frozenset((u, v))
        for u, listed in neighbors.items()
        for v in listed
    }
    require_at_most(len(edges), GRAPH_EDGES_MAX, messages.TOO_MANY_EDGES)
    return neighbors


def _require_listed_once(neighbors: dict[str, list[str]], node: str, listed: list[str]) -> None:
    """Check that one neighbour list names known vertices, each once.

    Args:
        neighbors: Every node's neighbour list.
        node: The node whose list is checked.
        listed: Its neighbour list.

    Raises:
        SolverInputError: On an unknown or repeated neighbour.
    """
    seen: set[str] = set()
    for neighbor in listed:
        require_vertex(neighbors, neighbor)
        if neighbor in seen:
            raise SolverInputError(
                messages.DUPLICATE_NEIGHBOR.format(vertex=node, neighbor=neighbor)
            )
        seen.add(neighbor)


def _require_symmetric(neighbors: dict[str, list[str]]) -> None:
    """Check that an undirected graph lists every edge from both ends.

    Args:
        neighbors: Every node's neighbour list.

    Raises:
        SolverInputError: On an edge listed from one end only.
    """
    for node, listed in neighbors.items():
        for neighbor in listed:
            if node not in neighbors[neighbor]:
                raise SolverInputError(messages.ASYMMETRIC_NEIGHBORS.format(u=node, v=neighbor))


def solve_bfs(graph: AdjacencyGraph, start: str) -> BfsResult:
    """Run breadth-first search, scanning each neighbour list in its given order.

    Args:
        graph: The graph.
        start: The start vertex.

    Returns:
        Visit order, distances, parents, tree edges and levels of the reached vertices.

    Raises:
        SolverInputError: If the graph is malformed or ``start`` is unknown.
    """
    neighbors = _checked_neighbors(graph)
    require_vertex(neighbors, start)
    distances = {start: 0}
    parents: dict[str, str | None] = {start: None}
    order = [start]
    tree: list[tuple[str, str]] = []
    queue = deque([start])
    while queue:
        u = queue.popleft()
        for v in neighbors[u]:
            if v not in distances:
                distances[v] = distances[u] + 1
                parents[v] = u
                order.append(v)
                tree.append((u, v))
                queue.append(v)
    levels: list[list[str]] = [[] for _ in range(distances[order[-1]] + 1)]
    for vertex in order:
        levels[distances[vertex]].append(vertex)
    return BfsResult(
        visit_order=order,
        distances=distances,
        parents=parents,
        tree_edges=tree,
        levels=levels,
        directed=graph.directed,
    )


def solve_dfs(graph: AdjacencyGraph, start: str, visit_all: bool = False) -> DfsResult:
    """Run depth-first search, scanning each neighbour list in its given order.

    Args:
        graph: The graph.
        start: The vertex the first tree grows from.
        visit_all: When True, keep starting new trees from unvisited vertices in
            ``graph.nodes`` order until every vertex is visited.

    Returns:
        Discovery and finish orders and times (from 1, as in CLRS), parents and the edges by
        class.

    Raises:
        SolverInputError: If the graph is malformed or ``start`` is unknown.
    """
    neighbors = _checked_neighbors(graph)
    require_vertex(neighbors, start)
    roots = [start, *graph.nodes] if visit_all else [start]
    return run_dfs(neighbors, roots, graph.directed)
