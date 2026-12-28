"""Solver inputs, the solver error, and how a solver result builds its answer keys.

The keys themselves are the stage 3.5 ``final`` keys from ``kitzur_contracts.final_keys``.
"""

from kitzur_contracts.final_keys import (
    EdgeListFinalKey,
    ExactStringFinalKey,
    FinalFormat,
    NumberFinalKey,
    SequenceFinalKey,
)
from pydantic import BaseModel, ConfigDict, FiniteFloat, ValidationError

from app import messages

type SolverKey = NumberFinalKey | SequenceFinalKey | EdgeListFinalKey | ExactStringFinalKey

# Each key model's ``format`` tag, so solver code names the model once instead of twice.
_KEY_FORMATS: dict[type[SolverKey], FinalFormat] = {
    NumberFinalKey: FinalFormat.NUMBER,
    SequenceFinalKey: FinalFormat.SEQUENCE,
    EdgeListFinalKey: FinalFormat.EDGE_LIST,
    ExactStringFinalKey: FinalFormat.EXACT_STRING,
}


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
    weight: FiniteFloat


class WeightedGraph(_Strict):
    """A graph given as a node list and a weighted edge list."""

    nodes: list[str]
    edges: list[WeightedEdge]
    directed: bool = False


class HuffmanSymbol(_Strict):
    """One Huffman symbol and its frequency (a count or a probability)."""

    symbol: str
    frequency: FiniteFloat


class AdjacencyGraph(_Strict):
    """A graph given as ordered neighbour lists; a node missing from ``neighbors`` has none.

    A self-loop is listed once, in its own node's list (in an undirected graph too). BFS skips
    it; DFS records it once as a back edge, as CLRS does.
    """

    nodes: list[str]
    neighbors: dict[str, list[str]]
    directed: bool = False


def solver_key[K: SolverKey](model: type[K], **fields: object) -> K:
    """Build an answer key, turning a value the key format cannot hold into a solver error.

    Args:
        model: One of the ``kitzur_contracts.final_keys`` models.
        **fields: Its fields, without ``format`` (taken from ``_KEY_FORMATS``).

    Returns:
        The key.

    Raises:
        SolverInputError: If the answer breaks a key bound (too long, too many items, not finite,
            or a character the typed answer is split on).
    """
    try:
        return model(format=_KEY_FORMATS[model], **fields)
    except ValidationError as error:
        reason = error.errors()[0]["msg"]
        raise SolverInputError(messages.KEY_OUT_OF_BOUNDS.format(reason=reason)) from error
