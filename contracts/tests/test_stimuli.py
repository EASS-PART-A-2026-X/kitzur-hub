"""Stimuli: the discriminated union and each kind's own rules."""

import pytest
from pydantic import TypeAdapter, ValidationError

from kitzur_contracts.stimuli import (
    GraphStimulus,
    MathStimulus,
    Stimulus,
    StringStimulus,
    TableStimulus,
    TextStimulus,
)

ADAPTER = TypeAdapter(Stimulus)
GRAPH = {
    "kind": "graph",
    "id": "g",
    "title": "G",
    "nodes": [{"id": "a", "label": "A"}, {"id": "b", "label": "B", "x": 10, "y": 90}],
    "edges": [{"source": "a", "target": "b", "weight": "X"}],
}


@pytest.mark.parametrize(
    ("body", "model"),
    [
        ({"kind": "text", "id": "t", "title": "T", "body": "story"}, TextStimulus),
        (
            {"kind": "table", "id": "t", "title": "T", "headers": ["w", "v"], "rows": [["1", "2"]]},
            TableStimulus,
        ),
        (GRAPH, GraphStimulus),
        ({"kind": "string", "id": "s", "title": "S", "value": "abab"}, StringStimulus),
        ({"kind": "math", "id": "m", "title": "M", "latex": r"\sum_i w_i"}, MathStimulus),
    ],
)
def test_kind_selects_the_model(body: dict, model: type) -> None:
    """The ``kind`` tag picks the stimulus model."""
    assert isinstance(ADAPTER.validate_python(body), model)


def test_defaults() -> None:
    """Strings are indexed and formulas are display blocks unless the author says otherwise."""
    text = ADAPTER.validate_python({"kind": "string", "id": "s", "title": "S", "value": "ab"})
    math = ADAPTER.validate_python({"kind": "math", "id": "m", "title": "M", "latex": "x"})
    assert isinstance(text, StringStimulus) and text.indexed
    assert isinstance(math, MathStimulus) and math.display


def test_variable_weight_is_text() -> None:
    """A variable weight such as X needs no special case."""
    graph = ADAPTER.validate_python(GRAPH)
    assert isinstance(graph, GraphStimulus) and graph.edges[0].weight == "X"


@pytest.mark.parametrize(
    "override",
    [
        {"edges": [{"source": "a", "target": "z"}]},
        {"nodes": [{"id": "a", "label": "A"}, {"id": "a", "label": "B"}]},
        {"nodes": [{"id": "a", "label": "A", "x": 101}]},
        {"nodes": []},
        {"edges": [{"source": "a", "target": "a"}]},
    ],
)
def test_graph_rules(override: dict) -> None:
    """Edges join two known nodes, node ids are unique and coordinates stay inside 0 to 100."""
    with pytest.raises(ValidationError):
        ADAPTER.validate_python({**GRAPH, **override})


def test_table_rows_match_headers() -> None:
    """Every row has one cell per header."""
    with pytest.raises(ValidationError, match="2 cells"):
        ADAPTER.validate_python(
            {"kind": "table", "id": "t", "title": "T", "headers": ["a", "b"], "rows": [["1"]]}
        )


def test_unknown_kind_and_extra_fields_fail() -> None:
    """An unknown kind or a field the kind does not have is rejected."""
    with pytest.raises(ValidationError):
        ADAPTER.validate_python({"kind": "html", "id": "h", "title": "H"})
    with pytest.raises(ValidationError):
        ADAPTER.validate_python({"kind": "text", "id": "t", "title": "T", "body": "b", "html": "x"})
