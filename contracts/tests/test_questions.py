"""Question model v2: part shapes, sub-parts, key stripping and question-wide rules."""

import pytest
from pydantic import TypeAdapter, ValidationError

from kitzur_contracts.final_keys import FinalKey, NumberFinalKey
from kitzur_contracts.questions import (
    ChoiceMode,
    PartPublic,
    PartSpec,
    check_refs,
    check_structure,
    choice_mode,
    leaf_parts,
    public_part,
    stimulus_refs,
)

CHOICE = {
    "id": "a",
    "label": "א",
    "points": 5,
    "answer_type": "choice",
    "options": ["O(n)", "O(n log n)", "O(n^2)"],
    "correct_index": 1,
    "explanation": "Sorting dominates.",
}
FINAL = {
    "id": "b",
    "label": "ב",
    "points": 10,
    "answer_type": "final",
    "final_format": "number",
    "final_key": {"format": "number", "value": 42, "tolerance": 0.5},
    "explanation": "Fill the table.",
}
RUBRIC = {
    "id": "c",
    "label": "ג",
    "points": 6,
    "answer_type": "rubric",
    "model_solution": "By induction on n.",
    "rubric": [
        {"id": "base", "text": "Base case", "points": 2},
        {"id": "step", "text": "Induction step", "points": 4},
    ],
}
KEY_FIELDS = {"correct_index", "final_key", "explanation", "model_solution", "rubric"}


@pytest.mark.parametrize("body", [CHOICE, FINAL, RUBRIC])
def test_each_answer_type_accepts_its_shape(body: dict) -> None:
    """A well-formed part of every answer type validates."""
    assert PartSpec.model_validate(body).answer_type == body["answer_type"]


@pytest.mark.parametrize(
    "override",
    [
        {"options": ["a"]},
        {"options": ["a", "a"]},
        {"options": ["a", " "]},
        {"options": ["a", "b", "c", "d", "e", "f", "g"]},
        {"correct_index": None},
        {"correct_index": 3},
        {"final_format": "number"},
        {"rubric": [{"id": "x", "text": "x", "points": 1}]},
    ],
)
def test_choice_shape_is_enforced(override: dict) -> None:
    """Choice needs 2 to 6 distinct options, an index in range and no other type's fields."""
    with pytest.raises(ValidationError):
        PartSpec.model_validate({**CHOICE, **override})


@pytest.mark.parametrize(
    "override",
    [
        {"final_key": None},
        {"final_format": None},
        {"final_format": "sequence"},
        {"final_key": {"format": "number", "value": 1, "tolerance": -1}},
        {"final_key": {"format": "number", "value": float("nan")}},
        {"options": ["a", "b"]},
    ],
)
def test_final_shape_is_enforced(override: dict) -> None:
    """Final needs a key in the declared format, a finite value and a tolerance of at least 0."""
    with pytest.raises(ValidationError):
        PartSpec.model_validate({**FINAL, **override})


@pytest.mark.parametrize(
    "override",
    [
        {"model_solution": None},
        {"rubric": []},
        {"rubric": [{"id": "a", "text": "x", "points": 3}, {"id": "a", "text": "y", "points": 3}]},
        {"rubric": [{"id": "a", "text": "x", "points": 5}]},
        {"correct_index": 0},
    ],
)
def test_rubric_shape_is_enforced(override: dict) -> None:
    """Rubric needs a model solution and uniquely named items worth exactly the part's points."""
    with pytest.raises(ValidationError):
        PartSpec.model_validate({**RUBRIC, **override})


def test_leaf_needs_answer_type() -> None:
    """A part without sub-parts must say how it is answered."""
    with pytest.raises(ValidationError, match="answer_type"):
        PartSpec.model_validate({"id": "a", "label": "א", "points": 1})


def container(**extra: object) -> dict:
    """A part made of a choice and a final sub-part, worth their sum."""
    return {
        "id": "q",
        "label": "1",
        "points": 15,
        "sub_parts": [CHOICE, FINAL],
        **extra,
    }


def test_sub_parts_are_leaves_in_order() -> None:
    """Leaves are the sub-parts of a container and the part itself otherwise."""
    parts = [PartSpec.model_validate(container()), PartSpec.model_validate(RUBRIC)]
    assert [leaf.id for leaf in leaf_parts(parts)] == ["a", "b", "c"]


@pytest.mark.parametrize(
    "extra",
    [
        {"points": 14},
        {"answer_type": "choice"},
        {"explanation": "x"},
        {"sub_parts": [CHOICE, {**FINAL, "id": "a"}]},
        {"sub_parts": [CHOICE, {**container(), "id": "deep", "label": "x"}]},
    ],
)
def test_container_rules(extra: dict) -> None:
    """A container has no answer of its own, unique one-level sub-parts and their sum of points."""
    with pytest.raises(ValidationError):
        PartSpec.model_validate(container(**extra))


def test_public_part_strips_every_key() -> None:
    """Keys, explanations, model solutions and rubrics are gone, at every depth."""
    spec = PartSpec.model_validate(container(points=11, sub_parts=[CHOICE, RUBRIC]))
    public = public_part(spec).model_dump()
    for item in (public, *public["sub_parts"]):
        assert KEY_FIELDS.isdisjoint(item)
    assert public["sub_parts"][0]["options"] == CHOICE["options"]
    assert public["sub_parts"][1]["answer_type"] == "rubric"


def test_public_model_has_no_key_fields() -> None:
    """The public schema itself cannot carry a key, whatever builds it."""
    assert KEY_FIELDS.isdisjoint(PartPublic.model_fields)


def test_final_key_union_picks_by_format() -> None:
    """The ``format`` tag selects the key model; defaults match the locked solver shapes."""
    key = TypeAdapter(FinalKey).validate_python({"format": "number", "value": 3})
    assert key == NumberFinalKey(format="number", value=3, tolerance=0.0)
    edges = TypeAdapter(FinalKey).validate_python({"format": "edge_list", "edges": [["A", "B"]]})
    assert (edges.edges, edges.ordered, edges.directed) == ([("A", "B")], True, False)


def test_structure_rules() -> None:
    """Part and stimulus ids are unique; choose_k leaves at least one part out."""
    parts = [PartSpec.model_validate(container()), PartSpec.model_validate(RUBRIC)]
    check_structure(parts, ["s1", "s2"], choose_k=1)
    with pytest.raises(ValueError, match="Part ids"):
        check_structure([*parts, PartSpec.model_validate(CHOICE)], [], None)
    with pytest.raises(ValueError, match="Stimulus ids"):
        check_structure(parts, ["s1", "s1"], None)
    for bad in (0, 2):
        with pytest.raises(ValueError, match="choose_k"):
            check_structure(parts, [], bad)


def test_refs_must_exist() -> None:
    """Every stimulus a part or sub-part names must be known."""
    sub = {**CHOICE, "stimulus_refs": ["graph"]}
    parts = [PartSpec.model_validate(container(sub_parts=[sub, FINAL]))]
    assert stimulus_refs(parts) == {"graph"}
    check_refs(parts, {"graph"})
    with pytest.raises(ValueError, match="graph"):
        check_refs(parts, {"table"})


def test_stimulus_refs_are_capped_and_unique() -> None:
    """A part names each stimulus once, and at most as many as a question can hold."""
    with pytest.raises(ValidationError, match="Stimulus reference ids"):
        PartSpec.model_validate({**CHOICE, "stimulus_refs": ["g", "g"]})
    with pytest.raises(ValidationError, match="at most 8"):
        PartSpec.model_validate({**CHOICE, "stimulus_refs": [f"s{i}" for i in range(9)]})


@pytest.mark.parametrize(
    "key",
    [
        {"format": "sequence", "items": ["a,b"]},
        {"format": "sequence", "items": ["O(n log n)"]},
        {"format": "sequence", "items": ["[1]"]},
        {"format": "edge_list", "edges": [["v-1", "v-2"]]},
        {"format": "edge_list", "edges": [["A B", "C"]]},
        {"format": "edge_list", "edges": [["(A)", "B"]]},
    ],
)
def test_keys_cannot_hold_separators(key: dict) -> None:
    """An item or node name holding a separator, bracket or dash could never be matched."""
    with pytest.raises(ValidationError, match="pattern"):
        TypeAdapter(FinalKey).validate_python(key)


def test_choice_mode_follows_choose_k() -> None:
    """No choose_k means every part counts."""
    assert (choice_mode(None), choice_mode(2)) == (ChoiceMode.MANDATORY, ChoiceMode.CHOOSE_K)
