"""Pure scorer for a saved mock exam: its template, the lectures and the past exams."""

import math
from dataclasses import dataclass
from enum import StrEnum

from app.models.mock_exam import MockExam, MockExamQuestion
from app.pipelines.mock_exam.checks import QuestionRejected, check_no_copy, phrases
from kitzur_contracts.mock_exams import GeneratedQuestionDraft
from kitzur_contracts.questions import POINTS_TOLERANCE, AnswerType, PartGrounding, PartSpec
from kitzur_contracts.templates import (
    SOLVER_FINAL_FORMAT,
    ExamTemplateSpec,
    SolverKind,
    TemplateQuestion,
    template_leaf_parts,
    template_question_points,
)

from evals.scoring import FAIL, is_hebrew_text, quote_in_segment, score, share
from evals.types import Scores, Segments

WORD_SEPARATOR = " "


class MockExamMetric(StrEnum):
    """What the mock exam suite measures."""

    COMPLETION_RATE = "completion_rate"
    STRUCTURE_MATCH = "structure_match"
    SOLVER_VERIFIED_RATE = "solver_verified_rate"
    GROUNDING_RATE = "grounding_rate"
    NO_COPY_PASS_RATE = "no_copy_pass_rate"
    HEBREW_RATE = "hebrew_rate"


@dataclass(frozen=True)
class MockExamEvidence:
    """A saved mock exam and what it is checked against.

    Attributes:
        template: The confirmed template the exam was written from.
        exam: The saved exam, or None when the job saved none.
        questions: The saved questions in position order.
        segments: Every stored segment by ``(lecture_id, segment_index)``.
        past_exam_texts: Every past exam of the course.
    """

    template: ExamTemplateSpec
    exam: MockExam | None
    questions: list[MockExamQuestion]
    segments: Segments
    past_exam_texts: list[str]


def _matched(evidence: MockExamEvidence) -> dict[str, TemplateQuestion]:
    """Return the template questions the exam wrote at least once, by id."""
    written = {q.template_question_id for q in evidence.questions}
    return {q.id: q for q in evidence.template.questions if q.id in written}


def _close(a: float, b: float) -> bool:
    """True when two point values are equal within the contract's tolerance."""
    return math.isclose(a, b, abs_tol=POINTS_TOLERANCE)


def _structure_matches(evidence: MockExamEvidence) -> bool:
    """True when the exam keeps the template's frame for the questions that survived.

    Developer note: the pipeline may save an exam with only some questions and then lowers the
    total and the cap to match (``app.pipelines.mock_exam.assembly``), so the expected points
    are recomputed from the surviving template questions, not the full template.
    """
    exam, template, questions = evidence.exam, evidence.template, evidence.questions
    ids = [q.template_question_id for q in questions]
    matched = _matched(evidence)
    if exam is None or not questions or len(set(ids)) != len(ids) or len(matched) != len(ids):
        return False
    total = sum(template_question_points(q) for q in matched.values())
    by_id = {q.id: q.template_question_id for q in questions}
    return (
        exam.duration_minutes == template.duration_minutes
        and _close(exam.total_points, total)
        and _close(exam.cap_points, min(template.cap_points, total))
        and all(
            q.choose_k == matched[q.template_question_id].choose_k
            and by_id.get(q.shared_stimulus_from_id)
            == matched[q.template_question_id].shares_stimulus_with
            for q in questions
        )
    )


def _solver_leaf_ok(question: MockExamQuestion, leaf_id: str, kind: SolverKind) -> bool:
    """True when a solver leaf is a final part in its solver's format, keyed, with its stimulus.

    Developer note: the backend draws the solver's stimulus and computes the key; a part that
    refers to no stimulus of the question was never built from a solver instance.
    """
    shown = {stimulus.id for stimulus in question.stimuli}
    for part in question.parts:
        for leaf in part.sub_parts or [part]:
            if leaf.id == leaf_id:
                refs = {*part.stimulus_refs, *leaf.stimulus_refs}
                return (
                    leaf.answer_type == AnswerType.FINAL
                    and leaf.final_format == SOLVER_FINAL_FORMAT[kind]
                    and leaf.final_key is not None
                    and bool(refs & shown)
                )
    return False


def _solver_keys(evidence: MockExamEvidence) -> list[bool]:
    """For each solver-backed template leaf: did it reach the exam built and verified?"""
    saved = {q.template_question_id: q for q in evidence.questions}
    return [
        question.id in saved and _solver_leaf_ok(saved[question.id], leaf.id, leaf.solver_kind)
        for question in evidence.template.questions
        for leaf in template_leaf_parts(question.parts)
        if leaf.solver_kind != SolverKind.NONE
    ]


def _items(question: MockExamQuestion) -> list[PartSpec]:
    """Return every part and sub-part of a question."""
    return [item for part in question.parts for item in (part, *part.sub_parts)]


def _grounded(question: MockExamQuestion, segments: Segments) -> bool:
    """True when the question has groundings and every one quotes its stored segment."""
    groundings: list[PartGrounding] = [
        item.grounding for item in _items(question) if item.grounding is not None
    ]
    return bool(groundings) and all(
        quote_in_segment(segments, g.lecture_id, g.segment_index, g.quote) for g in groundings
    )


def _shown_text(question: MockExamQuestion) -> str:
    """Return the stem and every leaf part's prompt, as the student reads them."""
    leaves = [leaf for part in question.parts for leaf in (part.sub_parts or [part])]
    prompts = [leaf.prompt for leaf in leaves if leaf.prompt]
    return WORD_SEPARATOR.join([question.prompt, *prompts])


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
    questions = [] if evidence.exam is None else evidence.questions
    scores: Scores = {
        MockExamMetric.COMPLETION_RATE: len(_matched(evidence)) / len(evidence.template.questions)
        if questions
        else FAIL,
        MockExamMetric.STRUCTURE_MATCH: score(_structure_matches(evidence)),
        MockExamMetric.GROUNDING_RATE: share(_grounded(q, evidence.segments) for q in questions),
        MockExamMetric.NO_COPY_PASS_RATE: share(
            is_original(q, evidence.past_exam_texts) for q in questions
        ),
        MockExamMetric.HEBREW_RATE: share(is_hebrew_text(_shown_text(q)) for q in questions),
    }
    solver = _solver_keys(evidence)
    if solver:
        scores[MockExamMetric.SOLVER_VERIFIED_RATE] = share(solver)
    return scores
