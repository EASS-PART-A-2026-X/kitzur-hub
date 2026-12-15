"""Pure scorers for template extraction (against a golden template) and saved mock exams."""

import math
from dataclasses import dataclass
from enum import StrEnum

from app.models.mock_exam import MockExam, MockExamQuestion
from app.pipelines.mock_exam.checks import QuestionRejected, check_no_copy, phrases
from kitzur_contracts.mock_exams import GeneratedQuestionDraft
from kitzur_contracts.questions import leaf_parts
from kitzur_contracts.templates import (
    ExamTemplateSpec,
    SolverKind,
    TemplatePart,
    template_leaf_parts,
    template_total_points,
)

from evals.scoring import FAIL, SegmentTexts, is_hebrew_text, quote_in_segment, score, share
from evals.types import Scores


class TemplateMetric(StrEnum):
    """What the template extraction suite measures."""

    QUESTION_COUNT_MATCH = "question_count_match"
    POINTS_AND_CAP_MATCH = "points_and_cap_match"
    CHOOSE_K_MATCH = "choose_k_match"
    SHARED_STIMULUS_MATCH = "shared_stimulus_match"
    ANSWER_TYPE_ACCURACY = "answer_type_accuracy"
    SOLVER_KIND_RECALL = "solver_kind_recall"


class MockExamMetric(StrEnum):
    """What the mock exam suite measures."""

    COMPLETION_RATE = "completion_rate"
    STRUCTURE_MATCH = "structure_match"
    SOLVER_VERIFIED_RATE = "solver_verified_rate"
    GROUNDING_RATE = "grounding_rate"
    NO_COPY_PASS_RATE = "no_copy_pass_rate"
    HEBREW_RATE = "hebrew_rate"


def _leaf_pairs(
    actual: ExamTemplateSpec | None, expected: ExamTemplateSpec
) -> list[tuple[TemplatePart, TemplatePart | None]]:
    """Pair every golden leaf part with the extracted leaf at the same question and position."""
    pairs: list[tuple[TemplatePart, TemplatePart | None]] = []
    found = [] if actual is None else actual.questions
    for index, question in enumerate(expected.questions):
        theirs = template_leaf_parts(found[index].parts) if index < len(found) else []
        for position, leaf in enumerate(template_leaf_parts(question.parts)):
            pairs.append((leaf, theirs[position] if position < len(theirs) else None))
    return pairs


def score_template(actual: ExamTemplateSpec | None, expected: ExamTemplateSpec) -> Scores:
    """Score an extracted template against the golden one.

    Args:
        actual: The template the pipeline saved, or None when it saved none.
        expected: The golden template.

    Returns:
        A score per metric; solver recall only when the golden template has solver parts.
    """
    pairs = _leaf_pairs(actual, expected)
    solved = [(gold, got) for gold, got in pairs if gold.solver_kind != SolverKind.NONE]
    scores: Scores = {
        TemplateMetric.ANSWER_TYPE_ACCURACY: share(
            got is not None and got.answer_type == gold.answer_type for gold, got in pairs
        )
    }
    if solved:
        scores[TemplateMetric.SOLVER_KIND_RECALL] = share(
            got is not None and got.solver_kind == gold.solver_kind for gold, got in solved
        )
    if actual is None:
        return scores | dict.fromkeys(
            (
                TemplateMetric.QUESTION_COUNT_MATCH,
                TemplateMetric.POINTS_AND_CAP_MATCH,
                TemplateMetric.CHOOSE_K_MATCH,
                TemplateMetric.SHARED_STIMULUS_MATCH,
            ),
            FAIL,
        )
    scores[TemplateMetric.QUESTION_COUNT_MATCH] = score(
        len(actual.questions) == len(expected.questions)
    )
    scores[TemplateMetric.POINTS_AND_CAP_MATCH] = score(
        actual.duration_minutes == expected.duration_minutes
        and math.isclose(actual.cap_points, expected.cap_points)
        and math.isclose(template_total_points(actual), template_total_points(expected))
    )
    scores[TemplateMetric.CHOOSE_K_MATCH] = score(
        [q.choose_k for q in actual.questions] == [q.choose_k for q in expected.questions]
    )
    scores[TemplateMetric.SHARED_STIMULUS_MATCH] = score(
        [q.shares_stimulus_with for q in actual.questions]
        == [q.shares_stimulus_with for q in expected.questions]
    )
    return scores


@dataclass(frozen=True)
class MockExamEvidence:
    """A saved mock exam and what it is checked against.

    Attributes:
        template: The confirmed template the exam was written from.
        exam: The saved exam, or None when the job saved none.
        questions: The saved questions in position order.
        segments: Every segment's text by ``(lecture_id, segment_index)``.
        past_exam_texts: Every past exam of the course.
    """

    template: ExamTemplateSpec
    exam: MockExam | None
    questions: list[MockExamQuestion]
    segments: SegmentTexts
    past_exam_texts: list[str]


def _structure_matches(evidence: MockExamEvidence) -> bool:
    """True when points, cap, counting rules and shared-stimulus links follow the template."""
    exam, template = evidence.exam, evidence.template
    if exam is None:
        return False
    by_id = {q.id: q.template_question_id for q in evidence.questions}
    wanted = {q.id: q for q in template.questions}
    return (
        math.isclose(exam.total_points, template_total_points(template))
        and math.isclose(exam.cap_points, template.cap_points)
        and all(
            q.template_question_id in wanted
            and q.choose_k == wanted[q.template_question_id].choose_k
            and by_id.get(q.shared_stimulus_from_id)
            == wanted[q.template_question_id].shares_stimulus_with
            for q in evidence.questions
        )
    )


def _solver_keys(evidence: MockExamEvidence) -> list[bool]:
    """For each solver-backed template leaf: did it reach the exam with a verified key?"""
    saved = {q.template_question_id: q for q in evidence.questions}
    checks: list[bool] = []
    for question in evidence.template.questions:
        written = saved.get(question.id)
        keys = {} if written is None else {p.id: p.final_key for p in leaf_parts(written.parts)}
        checks.extend(
            keys.get(leaf.id) is not None
            for leaf in template_leaf_parts(question.parts)
            if leaf.solver_kind != SolverKind.NONE
        )
    return checks


def _grounded(question: MockExamQuestion, segments: SegmentTexts) -> bool:
    """True when at least one part points at a stored segment that holds its quote."""
    return any(
        item.grounding is not None
        and quote_in_segment(
            segments,
            item.grounding.lecture_id,
            item.grounding.segment_index,
            item.grounding.quote,
        )
        for part in question.parts
        for item in (part, *part.sub_parts)
    )


def is_original(question: MockExamQuestion, past_exam_texts: list[str]) -> bool:
    """True when the backend's own no-copy check accepts the saved question.

    Developer note: ``check_no_copy`` reads only the prompt, parts and stimuli, so the saved
    question is wrapped as a draft without re-validating fields the database already checked.
    """
    draft = GeneratedQuestionDraft.model_construct(
        prompt=question.prompt, parts=question.parts, stimuli=question.stimuli
    )
    try:
        check_no_copy(draft, [phrases(text) for text in past_exam_texts])
    except QuestionRejected:
        return False
    return True


def score_mock_exam(evidence: MockExamEvidence) -> Scores:
    """Score a saved mock exam against its template, the lectures and the past exams.

    Args:
        evidence: The exam, its questions and what they are checked against.

    Returns:
        A score per metric; solver verification only when the template has solver parts.
    """
    questions = evidence.questions
    scores: Scores = {
        MockExamMetric.COMPLETION_RATE: len(questions) / len(evidence.template.questions),
        MockExamMetric.STRUCTURE_MATCH: score(_structure_matches(evidence)),
        MockExamMetric.GROUNDING_RATE: share(_grounded(q, evidence.segments) for q in questions),
        MockExamMetric.NO_COPY_PASS_RATE: share(
            is_original(q, evidence.past_exam_texts) for q in questions
        ),
        MockExamMetric.HEBREW_RATE: share(is_hebrew_text(q.prompt) for q in questions),
    }
    solver = _solver_keys(evidence)
    if solver:
        scores[MockExamMetric.SOLVER_VERIFIED_RATE] = share(solver)
    return scores
