"""Mock exam drafts and warnings (stage 3.8a): what the AI writes for one question and solves.

A generated question carries its non-solver stimuli as data and its solver-backed instances as
``solver_bundles``; the backend draws those and checks every solver part's key against them.
"""

from enum import StrEnum
from typing import Literal, Self

from pydantic import BaseModel, Field, model_validator

from kitzur_contracts import messages
from kitzur_contracts.final_keys import FinalKey
from kitzur_contracts.limits import (
    CHOICE_OPTIONS_MAX,
    EXAM_WARNING_DETAIL_MAX,
    MAX_ANSWERS,
    MAX_PARTS,
    MAX_STIMULI,
    QUESTION_PROMPT_MAX,
    TOPIC_MAX,
)
from kitzur_contracts.messages import LIST_SEPARATOR
from kitzur_contracts.questions import AnswerType, PartSpec, check_structure, leaf_parts
from kitzur_contracts.solver_inputs import SolverInput
from kitzur_contracts.stimuli import FORBID, ShortId, Stimulus, require_unique


class ExamWarningCode(StrEnum):
    """Why a mock exam differs from its template."""

    PART_DROPPED_DOUBLE_SOLVE = "part_dropped_double_solve"
    QUESTION_DROPPED_VERIFICATION = "question_dropped_verification"
    QUESTION_SKIPPED_PARENT_FAILED = "question_skipped_parent_failed"
    QUESTION_NOT_WRITTEN = "question_not_written"
    CAP_ADJUSTED = "cap_adjusted"


class ExamWarning(BaseModel):
    """One change the generator made to the template, shown with the exam."""

    model_config = FORBID

    code: ExamWarningCode
    question_id: ShortId
    part_id: ShortId | None = None
    detail: str = Field(min_length=1, max_length=EXAM_WARNING_DETAIL_MAX)


class GeneratedQuestionDraft(BaseModel):
    """One generated question before the backend draws its solver stimuli and verifies its keys.

    ``part_solvers`` maps a solver-backed leaf part's id to the ``solver_bundles`` id it is
    solved on. Parts may also refer to a shared parent question's stimuli; those are resolved
    by the pipeline, so unknown stimulus references are not rejected here.
    """

    model_config = FORBID

    prompt: str = Field(min_length=1, max_length=QUESTION_PROMPT_MAX)
    topic: str = Field(min_length=1, max_length=TOPIC_MAX)
    choose_k: int | None = Field(default=None, ge=1)
    stimuli: list[Stimulus] = Field(default_factory=list, max_length=MAX_STIMULI)
    solver_bundles: dict[ShortId, SolverInput] = Field(default_factory=dict, max_length=MAX_STIMULI)
    part_solvers: dict[ShortId, ShortId] = Field(default_factory=dict, max_length=MAX_ANSWERS)
    parts: list[PartSpec] = Field(min_length=1, max_length=MAX_PARTS)

    @model_validator(mode="after")
    def check_draft(self) -> Self:
        """Check the question rules, the stimulus ids and the part to bundle map.

        Returns:
            The validated draft.

        Raises:
            ValueError: A rule is broken.
        """
        own = [stimulus.id for stimulus in self.stimuli]
        clash = sorted(set(own) & self.solver_bundles.keys())
        if clash:
            raise ValueError(messages.STIMULUS_ID_CLASH.format(ids=LIST_SEPARATOR.join(clash)))
        count = len(own) + len(self.solver_bundles)
        if count > MAX_STIMULI:
            raise ValueError(messages.TOO_MANY_STIMULI.format(limit=MAX_STIMULI, count=count))
        check_structure(self.parts, [*own, *self.solver_bundles], self.choose_k)
        leaves = {leaf.id for leaf in leaf_parts(self.parts)}
        not_leaves = sorted(self.part_solvers.keys() - leaves)
        if not_leaves:
            raise ValueError(
                messages.PART_SOLVER_NOT_LEAF.format(ids=LIST_SEPARATOR.join(not_leaves))
            )
        unknown = sorted(set(self.part_solvers.values()) - self.solver_bundles.keys())
        if unknown:
            raise ValueError(
                messages.PART_SOLVER_UNKNOWN_BUNDLE.format(ids=LIST_SEPARATOR.join(unknown))
            )
        return self


class SolvedPartAnswer(BaseModel):
    """The independent solver's answer to one choice or final part."""

    model_config = FORBID

    part_id: ShortId
    answer_type: Literal[AnswerType.CHOICE, AnswerType.FINAL]
    chosen_index: int | None = Field(default=None, ge=0, lt=CHOICE_OPTIONS_MAX)
    final_key: FinalKey | None = None

    @model_validator(mode="after")
    def check_shape(self) -> Self:
        """A choice answer has only ``chosen_index``; a final answer has only ``final_key``.

        Returns:
            The validated answer.

        Raises:
            ValueError: The filled field does not match the answer type.
        """
        is_choice = self.answer_type == AnswerType.CHOICE
        if (self.chosen_index is None) == is_choice or (self.final_key is None) != is_choice:
            raise ValueError(messages.SOLVED_ANSWER_SHAPE)
        return self


class SolvePartsDraft(BaseModel):
    """The independent solver's answers, one per target part."""

    model_config = FORBID

    answers: list[SolvedPartAnswer] = Field(min_length=1, max_length=MAX_ANSWERS)

    @model_validator(mode="after")
    def parts_once(self) -> Self:
        """Each part is answered once (``ValueError`` otherwise)."""
        require_unique((answer.part_id for answer in self.answers), "Answer part")
        return self
