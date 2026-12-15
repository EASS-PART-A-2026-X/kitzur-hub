"""Input checks and exact arithmetic shared by several solvers."""

import math
from collections.abc import Container, Iterable
from decimal import Decimal
from fractions import Fraction

from app import messages
from app.solvers.limits import GRAPH_NODES_MAX, NODE_ID_MAX
from app.solvers.types import SolverInputError

# Decimal's fixed-point format: never scientific notation, which a student does not write.
FIXED_POINT = "f"


def require_at_most(count: int, limit: int, message: str) -> None:
    """Check that a size is within its limit.

    Args:
        count: The size of the input.
        limit: The largest size allowed.
        message: Message template with the fields ``limit`` and ``count``.

    Raises:
        SolverInputError: If ``count`` is over ``limit``.
    """
    if count > limit:
        raise SolverInputError(message.format(limit=limit, count=count))


def require_unique_names(names: Iterable[str], empty: str, duplicate: str, longest: int) -> None:
    """Check that every name is non-empty, short enough and appears once.

    Args:
        names: Ids or node names in input order.
        empty: Message for an empty name.
        duplicate: Message template for a repeated name (field ``item_id``).
        longest: The most characters a name may have.

    Raises:
        SolverInputError: On the first empty, too long or repeated name.
    """
    seen: set[str] = set()
    for name in names:
        if not name:
            raise SolverInputError(empty)
        if len(name) > longest:
            raise SolverInputError(messages.NAME_TOO_LONG.format(name=name, limit=longest))
        if name in seen:
            raise SolverInputError(duplicate.format(item_id=name))
        seen.add(name)


def require_nodes(nodes: list[str]) -> None:
    """Check the graph's node list: within the size limit, names non-empty, short and unique.

    Args:
        nodes: The graph's node list.

    Raises:
        SolverInputError: On too many nodes, or an empty, too long or repeated node name.
    """
    require_at_most(len(nodes), GRAPH_NODES_MAX, messages.TOO_MANY_NODES)
    require_unique_names(nodes, messages.EMPTY_NODE, messages.DUPLICATE_NODE, NODE_ID_MAX)


def require_vertex(nodes: Container[str], vertex: str) -> None:
    """Check that ``vertex`` is one of ``nodes``.

    Args:
        nodes: The graph's nodes (a set or a map keyed by node).
        vertex: A vertex named by the caller.

    Raises:
        SolverInputError: If the vertex is not in the graph.
    """
    if vertex not in nodes:
        raise SolverInputError(messages.UNKNOWN_VERTEX.format(vertex=vertex))


def require_finite(u: str, v: str, weight: float) -> None:
    """Check that an edge weight is a finite number (no NaN or infinity).

    Args:
        u: One endpoint, for the message.
        v: The other endpoint, for the message.
        weight: The edge weight.

    Raises:
        SolverInputError: If the weight is NaN or infinite.
    """
    if not math.isfinite(weight):
        raise SolverInputError(messages.NON_FINITE_WEIGHT.format(u=u, v=v))


def exact(value: float) -> Fraction:
    """Return the decimal a float was written as, exactly (``0.1`` is ``1/10``).

    Developer note: ``str`` gives the shortest text that reads back as the same float, which is
    what the exam printed, so sums of exam numbers tie and round as they do on paper.
    """
    return Fraction(str(value))


def to_float(value: Fraction) -> float:
    """Convert an exact result back to a float.

    Raises:
        SolverInputError: If the result is too large for a float.
    """
    try:
        return float(value)
    except OverflowError as error:
        raise SolverInputError(messages.NON_FINITE_RESULT) from error


def format_number(value: float) -> str:
    """Show a number in fixed point without trailing zeros, as a student writes it.

    ``5.0`` is ``"5"`` and ``1e-07`` is ``"0.0000001"``; adding ``0.0`` turns ``-0.0`` into ``0``.

    Args:
        value: A finite number.

    Returns:
        Its shortest fixed-point text.
    """
    return format(Decimal(repr(value + 0.0)).normalize(), FIXED_POINT)
