"""Solver inputs, the solver error, and the answer-key shapes a solver result exports.

The four key models copy the stage 3.5 ``final`` keys (``kitzur_contracts.final_keys``) field for
field: names, defaults and bounds. ``tests/test_solvers_keys.py`` pins them so a drift fails a
test; once 3.5 is merged, stage 3.8 can import the contract models and delete this copy. The one
difference is that ``format`` has a default here, so solver code need not repeat it.
"""

from enum import StrEnum
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from app import messages
from app.solvers.limits import (
    EDGE_LIST_MAX,
    EXACT_STRING_MAX,
    SEQUENCE_ITEM_MAX,
    SEQUENCE_ITEMS_MAX,
    SHORT_ID_MAX,
)

# A sum of exact inputs, computed in exact arithmetic, is exact.
EXACT_TOLERANCE = 0.0

SequenceItem = Annotated[str, Field(min_length=1, max_length=SEQUENCE_ITEM_MAX)]
ShortId = Annotated[str, Field(min_length=1, max_length=SHORT_ID_MAX)]


class SolverInputError(ValueError):
    """Raised when a solver input is malformed (bad value, unknown vertex, disconnected graph)."""


class _Strict(BaseModel):
    """Base for solver models: no extra fields, no type coercion, immutable."""

    model_config = ConfigDict(extra="forbid", strict=True, frozen=True)


class KnapsackItem(_Strict):
    """One item of a 0/1 knapsack instance."""

    id: str
    weight: int
    value: int


class WeightedEdge(_Strict):
    """An edge between ``u`` and ``v`` with a fixed weight."""

    u: str
    v: str
    weight: float


class WeightedGraph(_Strict):
    """A graph given as a node list and a weighted edge list."""

    nodes: list[str]
    edges: list[WeightedEdge]
    directed: bool = False


class HuffmanSymbol(_Strict):
    """One Huffman symbol and its frequency (a count or a probability)."""

    symbol: str
    frequency: float


class AdjacencyGraph(_Strict):
    """A graph given as ordered neighbour lists; a node missing from ``neighbors`` has none.

    A self-loop is listed once, in its own node's list (in an undirected graph too). BFS skips
    it; DFS records it once as a back edge, as CLRS does.
    """

    nodes: list[str]
    neighbors: dict[str, list[str]]
    directed: bool = False


class KeyFormat(StrEnum):
    """The ``final`` answer formats a solver key can take."""

    NUMBER = "number"
    SEQUENCE = "sequence"
    EDGE_LIST = "edge_list"
    EXACT_STRING = "exact_string"


class NumberKey(_Strict):
    """A numeric answer, accepted within ``tolerance``."""

    format: Literal[KeyFormat.NUMBER] = KeyFormat.NUMBER
    value: float = Field(allow_inf_nan=False)
    tolerance: float = Field(default=EXACT_TOLERANCE, ge=0, allow_inf_nan=False)


class SequenceKey(_Strict):
    """A list of tokens, in order or as a set."""

    format: Literal[KeyFormat.SEQUENCE] = KeyFormat.SEQUENCE
    items: list[SequenceItem] = Field(min_length=1, max_length=SEQUENCE_ITEMS_MAX)
    ordered: bool = True
    case_sensitive: bool = False


class EdgeListKey(_Strict):
    """A list of edges, in order or as a set, with or without direction."""

    format: Literal[KeyFormat.EDGE_LIST] = KeyFormat.EDGE_LIST
    edges: list[tuple[ShortId, ShortId]] = Field(min_length=1, max_length=EDGE_LIST_MAX)
    ordered: bool = True
    directed: bool = False


class ExactStringKey(_Strict):
    """A short string compared exactly, optionally ignoring case or whitespace."""

    format: Literal[KeyFormat.EXACT_STRING] = KeyFormat.EXACT_STRING
    value: str = Field(min_length=1, max_length=EXACT_STRING_MAX)
    case_sensitive: bool = False
    ignore_whitespace: bool = True


def solver_key[K: BaseModel](model: type[K], **fields: object) -> K:
    """Build an answer key, turning a value the key format cannot hold into a solver error.

    Args:
        model: One of the key models.
        **fields: Its fields.

    Returns:
        The key.

    Raises:
        SolverInputError: If the answer breaks a key bound (too long, too many items, not finite).
    """
    try:
        return model(**fields)
    except ValidationError as error:
        reason = error.errors()[0]["msg"]
        raise SolverInputError(messages.KEY_OUT_OF_BOUNDS.format(reason=reason)) from error
