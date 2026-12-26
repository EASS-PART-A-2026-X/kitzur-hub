"""Question model v2: parts, sub-parts, answer types and answer keys (mock exam rules 1 to 3).

A question has stimuli and parts; a part may hold one level of sub-parts. Only leaf parts are
answered. ``PartSpec`` carries the answer key; ``PartPublic`` is what a student sees before
submitting, so keys, explanations, model solutions and rubrics never reach the practice screen.
"""

import math
from collections.abc import Iterable
from enum import StrEnum
from typing import Annotated, Self

from pydantic import BaseModel, Field, model_validator

from kitzur_contracts import messages
from kitzur_contracts.final_keys import FinalFormat, FinalKey
from kitzur_contracts.limits import (
    CHOICE_OPTIONS_MAX,
    CHOICE_OPTIONS_MIN,
    EXPLANATION_MAX,
    GROUNDING_QUOTE_MAX,
    MAX_STIMULI,
    MAX_SUB_PARTS,
    MODEL_SOLUTION_MAX,
    OPTION_MAX,
    PART_LABEL_MAX,
    PART_POINTS_MAX,
    PART_PROMPT_MAX,
    ROW_ID_MAX,
    RUBRIC_ITEMS_MAX,
    RUBRIC_TEXT_MAX,
    SEGMENT_TIME_MAX,
)
from kitzur_contracts.stimuli import FORBID, ShortId, require_unique

# Points are halves and quarters at most; a float sum of them is exact well inside this.
POINTS_TOLERANCE = 1e-6

Points = Annotated[float, Field(gt=0, le=PART_POINTS_MAX, allow_inf_nan=False)]


class AnswerType(StrEnum):
    """How a part is answered and graded. No answer type is graded by AI."""

    CHOICE = "choice"
    FINAL = "final"
    RUBRIC = "rubric"


class ChoiceMode(StrEnum):
    """Whether every part of a question counts, or only the best k (the exam's "choose 2 of 3")."""

    MANDATORY = "mandatory"
    CHOOSE_K = "choose_k"


class PartGrounding(BaseModel):
    """Where in the lectures a part is taught, for "rewatch 34:10" links."""

    model_config = FORBID

    lecture_id: int | None = Field(default=None, ge=1, le=ROW_ID_MAX)
    segment_index: int | None = Field(default=None, ge=0)
    timestamp: str | None = Field(default=None, min_length=1, max_length=SEGMENT_TIME_MAX)
    quote: str | None = Field(default=None, min_length=1, max_length=GROUNDING_QUOTE_MAX)


class RubricItem(BaseModel):
    """One point of a model solution the student ticks when their answer reached it."""

    model_config = FORBID

    id: ShortId
    text: str = Field(min_length=1, max_length=RUBRIC_TEXT_MAX)
    points: Points


Option = Annotated[str, Field(min_length=1, max_length=OPTION_MAX)]
ANSWER_FIELDS: dict[AnswerType, tuple[str, ...]] = {
    AnswerType.CHOICE: ("options", "correct_index"),
    AnswerType.FINAL: ("final_format", "final_key"),
    AnswerType.RUBRIC: ("model_solution", "rubric"),
}


class PartFields(BaseModel):
    """Fields a part shows the student in every state."""

    model_config = FORBID

    id: ShortId
    label: str = Field(min_length=1, max_length=PART_LABEL_MAX)
    prompt: str | None = Field(default=None, min_length=1, max_length=PART_PROMPT_MAX)
    points: Points
    answer_type: AnswerType | None = None
    stimulus_refs: list[ShortId] = Field(default_factory=list, max_length=MAX_STIMULI)
    grounding: PartGrounding | None = None
    options: list[Option] = Field(default_factory=list, max_length=CHOICE_OPTIONS_MAX)
    final_format: FinalFormat | None = None

    @model_validator(mode="after")
    def refs_once(self) -> Self:
        """A part names each stimulus once (``ValueError`` otherwise)."""
        require_unique(self.stimulus_refs, "Stimulus reference")
        return self


class PartSpec(PartFields):
    """A part with its answer key. ``answer_type`` is None only on a part that has sub-parts.

    A rubric part's model solution and rubric are part of its key: the result reveals them.
    """

    model_solution: str | None = Field(default=None, min_length=1, max_length=MODEL_SOLUTION_MAX)
    rubric: list[RubricItem] = Field(default_factory=list, max_length=RUBRIC_ITEMS_MAX)
    correct_index: int | None = Field(default=None, ge=0)
    final_key: FinalKey | None = None
    explanation: str | None = Field(default=None, min_length=1, max_length=EXPLANATION_MAX)
    sub_parts: list[PartSpec] = Field(default_factory=list, max_length=MAX_SUB_PARTS)

    def _filled(self, names: Iterable[str]) -> list[str]:
        """Return the names among ``names`` whose field holds a value."""
        return [name for name in names if getattr(self, name) not in (None, [])]

    @model_validator(mode="after")
    def check_shape(self) -> Self:
        """Enforce the fields each answer type needs, and the sub-part rules.

        Returns:
            The validated part.

        Raises:
            ValueError: The fields do not match the answer type or the sub-part rules.
        """
        every = [name for names in ANSWER_FIELDS.values() for name in names]
        if self.sub_parts:
            if self.answer_type is not None or self._filled([*every, "explanation"]):
                raise ValueError(messages.CONTAINER_NO_ANSWER)
            self._check_sub_parts()
            return self
        if self.answer_type is None:
            raise ValueError(messages.LEAF_NEEDS_TYPE)
        foreign = self._filled(
            name for name in every if name not in ANSWER_FIELDS[self.answer_type]
        )
        if foreign:
            raise ValueError(
                messages.FIELDS_NOT_FOR_TYPE.format(
                    fields=messages.LIST_SEPARATOR.join(foreign), answer_type=self.answer_type
                )
            )
        CHECKS[self.answer_type](self)
        return self

    def _check_sub_parts(self) -> None:
        """Sub-parts are one level deep, uniquely named and add up to the part's points."""
        if any(sub.sub_parts for sub in self.sub_parts):
            raise ValueError(messages.SUB_PART_DEPTH)
        require_unique((sub.id for sub in self.sub_parts), "Sub-part")
        total = sum(sub.points for sub in self.sub_parts)
        if not math.isclose(total, self.points, abs_tol=POINTS_TOLERANCE):
            raise ValueError(messages.CONTAINER_POINTS.format(total=total))


def _check_choice(part: PartSpec) -> None:
    """A choice part has distinct options and a correct index among them."""
    cleaned = [option.strip() for option in part.options]
    if (
        not CHOICE_OPTIONS_MIN <= len(cleaned) <= CHOICE_OPTIONS_MAX
        or not all(cleaned)
        or len(set(cleaned)) != len(cleaned)
        or part.correct_index is None
        or part.correct_index >= len(cleaned)
    ):
        raise ValueError(
            messages.CHOICE_NEEDS.format(low=CHOICE_OPTIONS_MIN, high=CHOICE_OPTIONS_MAX)
        )


def _check_final(part: PartSpec) -> None:
    """A final part has a key in its declared format."""
    if part.final_key is None or part.final_key.format != part.final_format:
        raise ValueError(messages.FINAL_NEEDS)


def _check_rubric(part: PartSpec) -> None:
    """A rubric part has a model solution and uniquely named items that add up to its points."""
    total = sum(item.points for item in part.rubric)
    if (
        part.model_solution is None
        or not part.rubric
        or not math.isclose(total, part.points, abs_tol=POINTS_TOLERANCE)
    ):
        raise ValueError(messages.RUBRIC_NEEDS)
    require_unique((item.id for item in part.rubric), "Rubric item")


CHECKS = {
    AnswerType.CHOICE: _check_choice,
    AnswerType.FINAL: _check_final,
    AnswerType.RUBRIC: _check_rubric,
}


class PartPublic(PartFields):
    """A part as shown while practising: no key, explanation, model solution or rubric.

    Mock exam rule 3: the student answers first; a rubric part's solution and rubric come in
    the attempt's result, and the ticks follow in a second request.
    """

    sub_parts: list[PartPublic] = Field(default_factory=list, max_length=MAX_SUB_PARTS)


def public_part(part: PartSpec) -> PartPublic:
    """Strip the answer key from a part and its sub-parts.

    Developer note: the public model is built from the shared visible fields only, so a key
    field added to ``PartSpec`` later stays hidden unless someone adds it to ``PartFields``.

    Args:
        part: Part with its key.

    Returns:
        The part without its key.
    """
    visible = part.model_dump(include=set(PartFields.model_fields))
    return PartPublic(**visible, sub_parts=[public_part(sub) for sub in part.sub_parts])


def leaf_parts(parts: Iterable[PartSpec]) -> list[PartSpec]:
    """Return the answerable parts: each part without sub-parts, and every sub-part.

    Args:
        parts: Top-level parts.

    Returns:
        The leaves in reading order.
    """
    return [leaf for part in parts for leaf in (part.sub_parts or [part])]


def stimulus_refs(parts: Iterable[PartSpec]) -> set[str]:
    """Return every stimulus id the parts and sub-parts refer to.

    Args:
        parts: Top-level parts.

    Returns:
        The referenced ids.
    """
    return {ref for part in parts for item in (part, *part.sub_parts) for ref in item.stimulus_refs}


def choice_mode(choose_k: int | None) -> ChoiceMode:
    """Name the counting rule a question's ``choose_k`` sets.

    Args:
        choose_k: How many parts count, or None when all do.

    Returns:
        The choice mode.
    """
    return ChoiceMode.MANDATORY if choose_k is None else ChoiceMode.CHOOSE_K


def check_structure(parts: list[PartSpec], stimulus_ids: list[str], choose_k: int | None) -> None:
    """Check the rules that span a whole question.

    Part and sub-part ids are unique across the question (answers are keyed by them), stimulus
    ids are unique, and ``choose_k`` leaves at least one part out.

    Args:
        parts: Top-level parts.
        stimulus_ids: Ids of the question's own stimuli.
        choose_k: How many parts count, or None when all do.

    Raises:
        ValueError: A rule is broken.
    """
    require_unique((item.id for part in parts for item in (part, *part.sub_parts)), "Part")
    require_unique(stimulus_ids, "Stimulus")
    if choose_k is not None and not 1 <= choose_k < len(parts):
        raise ValueError(messages.CHOOSE_K_RANGE.format(high=len(parts) - 1))


def check_refs(parts: list[PartSpec], known: set[str]) -> None:
    """Check that every stimulus a part refers to exists.

    Args:
        parts: Top-level parts.
        known: Ids of the stimuli the question can show (its own and any shared ones).

    Raises:
        ValueError: A part refers to an unknown stimulus.
    """
    unknown = sorted(stimulus_refs(parts) - known)
    if unknown:
        refs = messages.LIST_SEPARATOR.join(unknown)
        raise ValueError(messages.UNKNOWN_STIMULUS_REFS.format(refs=refs))
