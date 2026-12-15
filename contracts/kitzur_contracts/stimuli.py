"""Question stimuli: the text, table, graph, string or formula a question is about.

Stimuli are stored as data and drawn by the frontend; nobody writes markup (mock exam rule 2).
"""

from collections import Counter
from collections.abc import Iterable
from enum import StrEnum
from typing import Annotated, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, model_validator

from kitzur_contracts import messages
from kitzur_contracts.limits import (
    CAPTION_MAX,
    COORDINATE_MAX,
    EDGE_WEIGHT_MAX,
    GRAPH_EDGES_MAX,
    GRAPH_NODES_MAX,
    LATEX_MAX,
    NODE_LABEL_MAX,
    SHORT_ID_MAX,
    STIMULUS_TITLE_MAX,
    STRING_LABEL_MAX,
    STRING_VALUE_MAX,
    TABLE_CELL_MAX,
    TABLE_COLUMNS_MAX,
    TABLE_ROWS_MAX,
    TEXT_STIMULUS_MAX,
)

FORBID = ConfigDict(extra="forbid")

ShortId = Annotated[str, Field(min_length=1, max_length=SHORT_ID_MAX)]
Cell = Annotated[str, Field(max_length=TABLE_CELL_MAX)]
Coordinate = Annotated[float, Field(ge=0, le=COORDINATE_MAX, allow_inf_nan=False)]


class StimulusKind(StrEnum):
    """What a stimulus holds, and so how the frontend draws it."""

    TEXT = "text"
    TABLE = "table"
    GRAPH = "graph"
    STRING = "string"
    MATH = "math"


def duplicates(ids: Iterable[str]) -> list[str]:
    """Return the ids that appear more than once, in first-seen order.

    Args:
        ids: Ids to check.

    Returns:
        The repeated ids, each once.
    """
    return [item for item, count in Counter(ids).items() if count > 1]


def require_unique(ids: Iterable[str], what: str) -> None:
    """Raise when an id repeats, naming the repeats.

    Args:
        ids: Ids to check.
        what: Name of the items for the message.

    Raises:
        ValueError: An id appears more than once.
    """
    repeated = duplicates(ids)
    if repeated:
        raise ValueError(
            messages.DUPLICATE_IDS.format(what=what, ids=messages.LIST_SEPARATOR.join(repeated))
        )


class StimulusBase(BaseModel):
    """Fields every stimulus has: an id parts refer to, and a heading."""

    model_config = FORBID

    id: ShortId
    title: str = Field(min_length=1, max_length=STIMULUS_TITLE_MAX)


class TextStimulus(StimulusBase):
    """A scenario in prose, such as the story a knapsack question hides in."""

    kind: Literal[StimulusKind.TEXT]
    body: str = Field(min_length=1, max_length=TEXT_STIMULUS_MAX)


class TableStimulus(StimulusBase):
    """A table of short cells, such as item weights and values."""

    kind: Literal[StimulusKind.TABLE]
    headers: list[Cell] = Field(min_length=1, max_length=TABLE_COLUMNS_MAX)
    rows: list[list[Cell]] = Field(min_length=1, max_length=TABLE_ROWS_MAX)
    caption: str | None = Field(default=None, max_length=CAPTION_MAX)

    @model_validator(mode="after")
    def rows_match_headers(self) -> Self:
        """Every row has one cell per header.

        Returns:
            The validated table.

        Raises:
            ValueError: A row is shorter or longer than the header.
        """
        if any(len(row) != len(self.headers) for row in self.rows):
            raise ValueError(messages.TABLE_ROW_WIDTH.format(count=len(self.headers)))
        return self


class GraphNode(BaseModel):
    """A vertex; without coordinates the frontend places it on a circle."""

    model_config = FORBID

    id: ShortId
    label: str = Field(min_length=1, max_length=NODE_LABEL_MAX)
    x: Coordinate | None = None
    y: Coordinate | None = None


class GraphEdge(BaseModel):
    """An edge; the weight is text so a variable weight such as ``X`` needs no special case."""

    model_config = FORBID

    source: ShortId
    target: ShortId
    weight: str | None = Field(default=None, min_length=1, max_length=EDGE_WEIGHT_MAX)


class GraphStimulus(StimulusBase):
    """A directed or undirected graph, optionally weighted."""

    kind: Literal[StimulusKind.GRAPH]
    directed: bool = False
    nodes: list[GraphNode] = Field(min_length=1, max_length=GRAPH_NODES_MAX)
    edges: list[GraphEdge] = Field(default_factory=list, max_length=GRAPH_EDGES_MAX)

    @model_validator(mode="after")
    def edges_join_nodes(self) -> Self:
        """Node ids are unique and every edge joins two different ones.

        Returns:
            The validated graph.

        Raises:
            ValueError: A node id repeats, an edge names an unknown node or is a self-loop.
        """
        require_unique((node.id for node in self.nodes), "Node")
        known = {node.id for node in self.nodes}
        for edge in self.edges:
            if edge.source not in known or edge.target not in known:
                raise ValueError(
                    messages.UNKNOWN_EDGE_NODE.format(source=edge.source, target=edge.target)
                )
            if edge.source == edge.target:
                raise ValueError(messages.SELF_LOOP.format(node=edge.source))
        return self


class StringStimulus(StimulusBase):
    """A string shown letter by letter, with indices when ``indexed`` (KMP, edit distance)."""

    kind: Literal[StimulusKind.STRING]
    value: str = Field(min_length=1, max_length=STRING_VALUE_MAX)
    label: str | None = Field(default=None, min_length=1, max_length=STRING_LABEL_MAX)
    indexed: bool = True


class MathStimulus(StimulusBase):
    """A formula in LaTeX, drawn with KaTeX as a block (``display``) or inline."""

    kind: Literal[StimulusKind.MATH]
    latex: str = Field(min_length=1, max_length=LATEX_MAX)
    display: bool = True


Stimulus = Annotated[
    TextStimulus | TableStimulus | GraphStimulus | StringStimulus | MathStimulus,
    Field(discriminator="kind"),
]
