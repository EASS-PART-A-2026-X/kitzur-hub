"""The AI's key is untrusted: no rule it sets on its own key can turn a wrong answer right.

Every case pairs a trusted key with a wrong answer, then tries every combination of the rules
the AI could put on its proposed key (tolerance, order, case, direction, whitespace).
"""

from itertools import product
from typing import Any

import pytest
from kitzur_contracts.final_keys import FinalKey
from pydantic import TypeAdapter

from app.mock_exams.keys import keys_agree

KEY = TypeAdapter(FinalKey)
FLAGS = (False, True)
# Tolerances an AI could claim, from none to far wider than any exam answer.
TOLERANCES = (0.0, 0.01, 0.5, 1.0, 1000.0)


def _agrees(expected: dict[str, Any], proposed: dict[str, Any]) -> bool:
    """Parse both keys and compare them."""
    return keys_agree(KEY.validate_python(expected), KEY.validate_python(proposed))


def _variants(answer: dict[str, Any], **rules: tuple[object, ...]) -> list[dict[str, Any]]:
    """Return the answer with every combination of the given rule values."""
    names = list(rules)
    return [
        dict(answer, **dict(zip(names, values, strict=True))) for values in product(*rules.values())
    ]


NUMBERS = [
    ({"format": "number", "value": 7}, 8),
    ({"format": "number", "value": 7}, 7.01),
    ({"format": "number", "value": 7}, -7),
    ({"format": "number", "value": 1.375, "tolerance": 0.01}, 1.4),
]
SEQUENCES = [
    ({"format": "sequence", "items": ["A", "B"]}, ["B", "A"]),
    ({"format": "sequence", "items": ["A", "B"]}, ["A"]),
    ({"format": "sequence", "items": ["A", "B"], "ordered": False}, ["A", "B", "B"]),
    ({"format": "sequence", "items": ["A"], "case_sensitive": True}, ["a"]),
]
EDGE_LISTS = [
    ({"format": "edge_list", "edges": [("A", "B")], "directed": True}, [("B", "A")]),
    ({"format": "edge_list", "edges": [("A", "B"), ("C", "D")]}, [("C", "D"), ("A", "B")]),
    ({"format": "edge_list", "edges": [("A", "B"), ("C", "D")], "ordered": False}, [("A", "B")]),
]
STRINGS = [
    ({"format": "exact_string", "value": "X < 5", "case_sensitive": True}, "x < 5"),
    ({"format": "exact_string", "value": "a b", "ignore_whitespace": False}, "ab"),
    ({"format": "exact_string", "value": "X < 5"}, "X <= 5"),
]


@pytest.mark.parametrize(("expected", "wrong"), NUMBERS)
def test_number_tolerance_comes_from_the_trusted_key(
    expected: dict[str, Any], wrong: float
) -> None:
    """A wrong number stays wrong whatever tolerance the AI claims."""
    proposed = {"format": "number", "value": wrong}
    for variant in _variants(proposed, tolerance=TOLERANCES):
        assert not _agrees(expected, variant), variant


@pytest.mark.parametrize(("expected", "wrong"), SEQUENCES)
def test_sequence_rules_come_from_the_trusted_key(
    expected: dict[str, Any], wrong: list[str]
) -> None:
    """A wrong sequence stays wrong whatever order or case rule the AI claims."""
    proposed = {"format": "sequence", "items": wrong}
    for variant in _variants(proposed, ordered=FLAGS, case_sensitive=FLAGS):
        assert not _agrees(expected, variant), variant


@pytest.mark.parametrize(("expected", "wrong"), EDGE_LISTS)
def test_edge_list_rules_come_from_the_trusted_key(
    expected: dict[str, Any], wrong: list[tuple[str, str]]
) -> None:
    """A wrong edge list stays wrong whatever order or direction rule the AI claims."""
    proposed = {"format": "edge_list", "edges": wrong}
    for variant in _variants(proposed, ordered=FLAGS, directed=FLAGS):
        assert not _agrees(expected, variant), variant


@pytest.mark.parametrize(("expected", "wrong"), STRINGS)
def test_exact_string_rules_come_from_the_trusted_key(expected: dict[str, Any], wrong: str) -> None:
    """A wrong text stays wrong whatever case or whitespace rule the AI claims."""
    proposed = {"format": "exact_string", "value": wrong}
    for variant in _variants(proposed, case_sensitive=FLAGS, ignore_whitespace=FLAGS):
        assert not _agrees(expected, variant), variant


@pytest.mark.parametrize(
    ("expected", "rules"),
    [
        ({"format": "number", "value": 7}, {"tolerance": TOLERANCES}),
        ({"format": "sequence", "items": ["A", "B"]}, {"ordered": FLAGS, "case_sensitive": FLAGS}),
        ({"format": "edge_list", "edges": [("A", "B")]}, {"ordered": FLAGS, "directed": FLAGS}),
        (
            {"format": "exact_string", "value": "O(n)"},
            {"case_sensitive": FLAGS, "ignore_whitespace": FLAGS},
        ),
    ],
)
def test_right_answer_agrees_whatever_rules_the_ai_claims(
    expected: dict[str, Any], rules: dict[str, tuple[object, ...]]
) -> None:
    """The control: the AI's rules never make a right answer fail, so only the answer counts."""
    for variant in _variants(expected, **rules):
        assert _agrees(expected, variant), variant
