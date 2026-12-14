"""The solver key models match the stage 3.5 ``final`` key contract.

Code standard 3 allows the hand copy in ``app/solvers/types.py`` only with a test that fails on
drift. The expected shapes below are written out from ``kitzur_contracts.final_keys`` (3.5) with
literal bounds, so a changed default, bound or field name here fails. Once 3.5 is merged, stage
3.8 can import the contract models and replace this test with a direct comparison.
"""

import math

import pytest
from pydantic import BaseModel, ValidationError

from app.solvers.types import (
    EdgeListKey,
    ExactStringKey,
    NumberKey,
    SequenceKey,
    SolverInputError,
    solver_key,
)

SHORT_ID = {"maxLength": 20, "minLength": 1, "type": "string"}

# The 3.5 contract, field by field (``format`` aside, which the solver copy defaults).
CONTRACT = {
    NumberKey: {
        "value": {"type": "number"},
        "tolerance": {"default": 0.0, "minimum": 0, "type": "number"},
    },
    SequenceKey: {
        "items": {
            "items": {"maxLength": 40, "minLength": 1, "type": "string"},
            "maxItems": 50,
            "minItems": 1,
            "type": "array",
        },
        "ordered": {"default": True, "type": "boolean"},
        "case_sensitive": {"default": False, "type": "boolean"},
    },
    EdgeListKey: {
        "edges": {
            "items": {
                "maxItems": 2,
                "minItems": 2,
                "prefixItems": [SHORT_ID, SHORT_ID],
                "type": "array",
            },
            "maxItems": 100,
            "minItems": 1,
            "type": "array",
        },
        "ordered": {"default": True, "type": "boolean"},
        "directed": {"default": False, "type": "boolean"},
    },
    ExactStringKey: {
        "value": {"maxLength": 200, "minLength": 1, "type": "string"},
        "case_sensitive": {"default": False, "type": "boolean"},
        "ignore_whitespace": {"default": True, "type": "boolean"},
    },
}


def _fields(model: type[BaseModel]) -> dict[str, dict[str, object]]:
    """A key model's JSON schema properties without titles and without ``format``."""
    properties = model.model_json_schema()["properties"]
    return {
        name: {k: v for k, v in schema.items() if k != "title"}
        for name, schema in properties.items()
        if name != "format"
    }


@pytest.mark.parametrize("model", list(CONTRACT))
def test_key_matches_the_contract(model: type[BaseModel]) -> None:
    """Break-it check: names, defaults and bounds equal the 3.5 contract."""
    assert _fields(model) == CONTRACT[model]


@pytest.mark.parametrize("value", [math.inf, -math.inf, math.nan])
def test_number_key_refuses_non_finite_values(value: float) -> None:
    """Like the contract, a number key holds only finite numbers."""
    with pytest.raises(ValidationError):
        NumberKey(value=value)
    with pytest.raises(ValidationError):
        NumberKey(value=1, tolerance=value)


def test_solver_key_turns_a_bound_breach_into_a_solver_error() -> None:
    """An answer the key cannot hold is a solver error, not a raw validation error."""
    with pytest.raises(SolverInputError):
        solver_key(SequenceKey, items=[])
    with pytest.raises(SolverInputError):
        solver_key(NumberKey, value=math.inf)
    with pytest.raises(SolverInputError):
        solver_key(EdgeListKey, edges=[("a", "b" * 21)])
