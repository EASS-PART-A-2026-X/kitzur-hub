"""Depth-first search with discovery and finish times and edge classification."""

from dataclasses import dataclass, field

from kitzur_contracts.final_keys import EdgeListFinalKey, SequenceFinalKey

from app.solvers.types import solver_key


@dataclass(frozen=True)
class DfsResult:
    """A depth-first search.

    Attributes:
        discovery_order: Vertices in the order they were discovered.
        finish_order: Vertices in the order they finished.
        discovery_time: Each visited vertex's discovery time (the clock starts at 1).
        finish_time: Each visited vertex's finish time.
        parents: Each visited vertex's DFS-tree parent; None for a tree root.
        tree_edges: ``(parent, child)`` edges in discovery order.
        back_edges: Edges to an ancestor still open.
        forward_edges: Non-tree edges to a finished descendant (directed graphs only).
        cross_edges: Edges to a finished vertex that is not a descendant (directed graphs only).
        directed: Whether the graph was directed.
    """

    discovery_order: list[str]
    finish_order: list[str]
    discovery_time: dict[str, int]
    finish_time: dict[str, int]
    parents: dict[str, str | None]
    tree_edges: list[tuple[str, str]]
    back_edges: list[tuple[str, str]]
    forward_edges: list[tuple[str, str]]
    cross_edges: list[tuple[str, str]]
    directed: bool

    def discovery_key(self) -> SequenceFinalKey:
        """Return the discovery order as an ordered sequence key."""
        return solver_key(SequenceFinalKey, items=self.discovery_order, ordered=True)

    def finish_key(self) -> SequenceFinalKey:
        """Return the finish order as an ordered sequence key."""
        return solver_key(SequenceFinalKey, items=self.finish_order, ordered=True)

    def tree_edge_key(self) -> EdgeListFinalKey | None:
        """Return the tree edges as an ordered edge-list key, or None when no edge was followed."""
        if not self.tree_edges:
            return None
        return solver_key(
            EdgeListFinalKey, edges=self.tree_edges, ordered=True, directed=self.directed
        )


@dataclass
class _Search:
    """The mutable state of one search over a checked neighbour map."""

    neighbors: dict[str, list[str]]
    directed: bool
    clock: int = 0
    discovery: dict[str, int] = field(default_factory=dict)
    finish: dict[str, int] = field(default_factory=dict)
    parents: dict[str, str | None] = field(default_factory=dict)
    tree: list[tuple[str, str]] = field(default_factory=list)
    back: list[tuple[str, str]] = field(default_factory=list)
    forward: list[tuple[str, str]] = field(default_factory=list)
    cross: list[tuple[str, str]] = field(default_factory=list)
    finish_order: list[str] = field(default_factory=list)

    def visit(self, root: str) -> None:
        """Explore everything reachable from an undiscovered root.

        An explicit stack of neighbour iterators replaces recursion, so a long path cannot hit
        Python's recursion limit; the order is the same as the recursive version.
        """
        self._discover(root, None)
        stack = [(root, iter(self.neighbors[root]))]
        while stack:
            u, pending = stack[-1]
            v = next(pending, None)
            if v is None:
                stack.pop()
                self.clock += 1
                self.finish[u] = self.clock
                self.finish_order.append(u)
            elif v not in self.discovery:
                self.tree.append((u, v))
                self._discover(v, u)
                stack.append((v, iter(self.neighbors[v])))
            else:
                self._classify(u, v)

    def _discover(self, vertex: str, parent: str | None) -> None:
        """Stamp a vertex's discovery time and parent."""
        self.clock += 1
        self.discovery[vertex] = self.clock
        self.parents[vertex] = parent

    def _classify(self, u: str, v: str) -> None:
        """Classify the non-tree edge ``(u, v)`` to an already discovered ``v``.

        Developer note: in an undirected graph every edge is seen from both ends, so it is
        recorded once. The reverse of ``u``'s own tree edge (``v`` is its parent) is skipped, and
        an edge to a finished ``v`` was already recorded as a back edge when ``v`` scanned it.
        That leaves only back edges, as the theory says for undirected DFS. A directed edge to a
        finished vertex is forward when ``u`` was discovered first (``v`` is a descendant), else
        cross.
        """
        open_ = v not in self.finish
        if not self.directed:
            if open_ and v != self.parents[u]:
                self.back.append((u, v))
        elif open_:
            self.back.append((u, v))
        elif self.discovery[u] < self.discovery[v]:
            self.forward.append((u, v))
        else:
            self.cross.append((u, v))


def run_dfs(neighbors: dict[str, list[str]], roots: list[str], directed: bool) -> DfsResult:
    """Run DFS from each root that is still undiscovered, in order.

    Args:
        neighbors: A checked neighbour map with an entry for every vertex.
        roots: Candidate tree roots, the start first.
        directed: Whether the edges are directed.

    Returns:
        The search's orders, times, parents and classified edges.
    """
    search = _Search(neighbors=neighbors, directed=directed)
    for root in roots:
        if root not in search.discovery:
            search.visit(root)
    return DfsResult(
        discovery_order=list(search.discovery),
        finish_order=search.finish_order,
        discovery_time=search.discovery,
        finish_time=search.finish,
        parents=search.parents,
        tree_edges=search.tree,
        back_edges=search.back,
        forward_edges=search.forward,
        cross_edges=search.cross,
        directed=directed,
    )
