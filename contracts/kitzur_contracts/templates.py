"""Exam templates (stage 3.7): the structure of a course's exam, without any concrete question.

A template says how many questions an exam has, what each part tests and how it is answered,
and which parts a backend solver can check. Mock exams (stage 3.8) are generated from it.
"""

import math
from collections.abc import Iterable
from enum import StrEnum
from typing import Annotated, Self

from pydantic import BaseModel, Field, model_validator

from kitzur_contracts import messages
from kitzur_contracts.final_keys import FinalFormat
from kitzur_contracts.limits import (
    MAX_PARTS,
    MAX_SUB_PARTS,
    PART_LABEL_MAX,
    TEMPLATE_DURATION_MAX,
    TEMPLATE_DURATION_MIN,
    TEMPLATE_PATTERN_MAX,
    TEMPLATE_QUESTIONS_MAX,
    TEMPLATE_RULE_MAX,
    TEMPLATE_RULES_MAX,
    TOPIC_MAX,
)
from kitzur_contracts.questions import POINTS_TOLERANCE, AnswerType, Points
from kitzur_contracts.stimuli import FORBID, ShortId, StimulusKind, require_unique

Rule = Annotated[str, Field(min_length=1, max_length=TEMPLATE_RULE_MAX)]


class SolverKind(StrEnum):
    """Which backend solver computes a part's answer key, or none when the AI solves it."""

    NONE = "none"
    KNAPSACK_01_VALUE = "knapsack_01_value"
    KNAPSACK_01_ITEMS = "knapsack_01_items"
    KMP_PREFIX = "kmp_prefix"
    PRIM_ORDER = "prim_order"
    MST_EDGE_THRESHOLD = "mst_edge_threshold"
    HUFFMAN_AVG_BITS = "huffman_avg_bits"
    BFS_ORDER = "bfs_order"
    DFS_ORDER = "dfs_order"


# The final answer format each solver's key comes in.
SOLVER_FINAL_FORMAT: dict[SolverKind, FinalFormat] = {
    SolverKind.KNAPSACK_01_VALUE: FinalFormat.NUMBER,
    SolverKind.KNAPSACK_01_ITEMS: FinalFormat.SEQUENCE,
    SolverKind.KMP_PREFIX: FinalFormat.SEQUENCE,
    SolverKind.PRIM_ORDER: FinalFormat.EDGE_LIST,
    SolverKind.MST_EDGE_THRESHOLD: FinalFormat.NUMBER,
    SolverKind.HUFFMAN_AVG_BITS: FinalFormat.NUMBER,
    SolverKind.BFS_ORDER: FinalFormat.SEQUENCE,
    SolverKind.DFS_ORDER: FinalFormat.SEQUENCE,
}


class TemplatePart(BaseModel):
    """One part of a template question: what it tests and how it is answered.

    Like ``PartSpec``, a part either has sub-parts (one level deep) or an answer type.
    """

    model_config = FORBID

    id: ShortId
    label: str = Field(min_length=1, max_length=PART_LABEL_MAX)
    points: Points
    pattern: str = Field(min_length=1, max_length=TEMPLATE_PATTERN_MAX)
    stimulus_kind: StimulusKind | None = None
    answer_type: AnswerType | None = None
    final_format: FinalFormat | None = None
    solver_kind: SolverKind = SolverKind.NONE
    sub_parts: list[TemplatePart] = Field(default_factory=list, max_length=MAX_SUB_PARTS)

    @model_validator(mode="after")
    def check_shape(self) -> Self:
        """Enforce the container and leaf rules, and the solver's answer format.

        Returns:
            The validated part.

        Raises:
            ValueError: The fields break a container, leaf or solver rule.
        """
        if self.sub_parts:
            if (
                self.answer_type is not None
                or self.final_format is not None
                or self.solver_kind != SolverKind.NONE
            ):
                raise ValueError(messages.CONTAINER_NO_ANSWER)
            if any(sub.sub_parts for sub in self.sub_parts):
                raise ValueError(messages.SUB_PART_DEPTH)
            require_unique((sub.id for sub in self.sub_parts), "Sub-part")
            total = sum(sub.points for sub in self.sub_parts)
            if not math.isclose(total, self.points, abs_tol=POINTS_TOLERANCE):
                raise ValueError(messages.CONTAINER_POINTS.format(total=total))
            return self
        if self.answer_type is None:
            raise ValueError(messages.LEAF_NEEDS_TYPE)
        if (self.answer_type == AnswerType.FINAL) != (self.final_format is not None):
            raise ValueError(messages.FINAL_FORMAT_ONLY_FINAL)
        if self.solver_kind != SolverKind.NONE:
            expected = SOLVER_FINAL_FORMAT[self.solver_kind]
            if self.answer_type != AnswerType.FINAL or self.final_format != expected:
                raise ValueError(
                    messages.SOLVER_NEEDS.format(solver=self.solver_kind, final_format=expected)
                )
        return self


class TemplateQuestion(BaseModel):
    """One template question: its topic, parts and counting rule."""

    model_config = FORBID

    id: ShortId
    topic: str = Field(min_length=1, max_length=TOPIC_MAX)
    choose_k: int | None = Field(default=None, ge=1)
    shares_stimulus_with: ShortId | None = None
    parts: list[TemplatePart] = Field(min_length=1, max_length=MAX_PARTS)

    @model_validator(mode="after")
    def check_structure(self) -> Self:
        """Part ids are unique across the question, and ``choose_k`` leaves a part out.

        Returns:
            The validated question.

        Raises:
            ValueError: A rule is broken.
        """
        require_unique((item.id for part in self.parts for item in (part, *part.sub_parts)), "Part")
        if self.choose_k is not None and not 1 <= self.choose_k < len(self.parts):
            raise ValueError(messages.CHOOSE_K_RANGE.format(high=len(self.parts) - 1))
        return self


class ExamTemplateSpec(BaseModel):
    """A whole exam's structure: duration, score cap, rules and questions."""

    model_config = FORBID

    duration_minutes: int = Field(ge=TEMPLATE_DURATION_MIN, le=TEMPLATE_DURATION_MAX)
    cap_points: float = Field(gt=0, allow_inf_nan=False)
    rules: list[Rule] = Field(default_factory=list, max_length=TEMPLATE_RULES_MAX)
    questions: list[TemplateQuestion] = Field(min_length=1, max_length=TEMPLATE_QUESTIONS_MAX)

    @model_validator(mode="after")
    def check_exam(self) -> Self:
        """Check question ids, shared stimuli order and the score cap.

        Developer note: a question may share stimuli only with an earlier one, so the
        generator can build questions in order and a cycle is impossible by construction.

        Returns:
            The validated template.

        Raises:
            ValueError: A rule is broken.
        """
        require_unique((question.id for question in self.questions), "Question")
        seen: set[str] = set()
        for question in self.questions:
            ref = question.shares_stimulus_with
            if ref is not None and ref not in seen:
                raise ValueError(
                    messages.SHARED_STIMULUS_ORDER.format(question_id=question.id, ref=ref)
                )
            seen.add(question.id)
        total = template_total_points(self)
        if self.cap_points > total + POINTS_TOLERANCE:
            raise ValueError(messages.CAP_ABOVE_TOTAL.format(cap=self.cap_points, total=total))
        return self


def template_leaf_parts(parts: Iterable[TemplatePart]) -> list[TemplatePart]:
    """Return the answerable parts: each part without sub-parts, and every sub-part.

    Args:
        parts: Top-level parts.

    Returns:
        The leaves in reading order.
    """
    return [leaf for part in parts for leaf in (part.sub_parts or [part])]


def template_question_points(question: TemplateQuestion) -> float:
    """Return the most a question can earn: all parts, or its ``choose_k`` largest.

    Args:
        question: Template question.

    Returns:
        The question's maximum points.
    """
    points = sorted((part.points for part in question.parts), reverse=True)
    return sum(points if question.choose_k is None else points[: question.choose_k])


def template_total_points(spec: ExamTemplateSpec) -> float:
    """Return the most a whole exam can earn before its cap.

    Args:
        spec: Exam template.

    Returns:
        The sum of every question's maximum points.
    """
    return sum(template_question_points(question) for question in spec.questions)
