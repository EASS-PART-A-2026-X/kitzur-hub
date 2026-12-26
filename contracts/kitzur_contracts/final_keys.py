"""Answer keys of ``final`` parts: the student solves on paper and types the result.

These shapes are locked with the stage 3.6 solvers, which compute keys in exactly this form.
"""

from enum import StrEnum
from typing import Annotated, Literal

from pydantic import BaseModel, Field

from kitzur_contracts.limits import (
    EDGE_LIST_MAX,
    EXACT_STRING_MAX,
    SEQUENCE_ITEM_MAX,
    SEQUENCE_ITEMS_MAX,
    SHORT_ID_MAX,
)
from kitzur_contracts.stimuli import FORBID

# A typed sequence is split on commas, semicolons and spaces and may be wrapped in brackets, so
# an item holding one of them could never be matched.
SEQUENCE_ITEM_PATTERN = r"^[^\s,;()\[\]{}]+$"
# Every sign read as "-", as a regex range: hyphens, en and em dashes, the minus sign and the
# Hebrew maqaf.
DASH_SIGNS = r"\u2010-\u2015\u2212\u05be"
# A typed edge list is also split on dashes (and arrows), so a node name cannot hold one either.
EDGE_NODE_PATTERN = rf"^[^\s,;()\[\]{{}}<>{DASH_SIGNS}-]+$"

SequenceItem = Annotated[
    str, Field(min_length=1, max_length=SEQUENCE_ITEM_MAX, pattern=SEQUENCE_ITEM_PATTERN)
]
EdgeNode = Annotated[str, Field(min_length=1, max_length=SHORT_ID_MAX, pattern=EDGE_NODE_PATTERN)]


class FinalFormat(StrEnum):
    """The shape of a final answer the student solved on paper."""

    NUMBER = "number"
    SEQUENCE = "sequence"
    EDGE_LIST = "edge_list"
    EXACT_STRING = "exact_string"


class NumberFinalKey(BaseModel):
    """An integer or decimal answer, right when within ``tolerance``."""

    model_config = FORBID

    format: Literal[FinalFormat.NUMBER]
    value: float = Field(allow_inf_nan=False)
    tolerance: float = Field(default=0.0, ge=0, allow_inf_nan=False)


class SequenceFinalKey(BaseModel):
    """A sequence of tokens, such as a Prim order or a prefix function."""

    model_config = FORBID

    format: Literal[FinalFormat.SEQUENCE]
    items: list[SequenceItem] = Field(min_length=1, max_length=SEQUENCE_ITEMS_MAX)
    ordered: bool = True
    case_sensitive: bool = False


class EdgeListFinalKey(BaseModel):
    """A list of edges, such as the order Prim adds them or an MST's edge set."""

    model_config = FORBID

    format: Literal[FinalFormat.EDGE_LIST]
    edges: list[tuple[EdgeNode, EdgeNode]] = Field(min_length=1, max_length=EDGE_LIST_MAX)
    ordered: bool = True
    directed: bool = False


class ExactStringFinalKey(BaseModel):
    """A short exact text, such as a Huffman code or a complexity like ``O(n log n)``."""

    model_config = FORBID

    format: Literal[FinalFormat.EXACT_STRING]
    value: str = Field(min_length=1, max_length=EXACT_STRING_MAX)
    case_sensitive: bool = False
    ignore_whitespace: bool = True


FinalKey = Annotated[
    NumberFinalKey | SequenceFinalKey | EdgeListFinalKey | ExactStringFinalKey,
    Field(discriminator="format"),
]
