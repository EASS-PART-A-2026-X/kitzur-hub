"""The mock exam scorer on a real offline exam, and on copies broken one way at a time."""

from dataclasses import replace

import pytest
from app.models.mock_exam import MockExamQuestion
from kitzur_contracts.final_keys import FinalFormat, NumberFinalKey
from kitzur_contracts.questions import PartGrounding, PartSpec
from kitzur_contracts.templates import template_question_points

from evals.scoring_exam import MockExamEvidence, MockExamMetric, score_mock_exam

INVENTED = PartGrounding(lecture_id=1, segment_index=0, quote="משפט שהמרצה מעולם לא אמר")
ENGLISH = "Compute the maximum value the drone can carry."


def _with_question(evidence: MockExamEvidence, index: int, **update) -> MockExamEvidence:
    """Return the evidence with one saved question's fields replaced."""
    questions = list(evidence.questions)
    questions[index] = questions[index].model_copy(update=update)
    return replace(evidence, questions=questions)


def _with_parts(question: MockExamQuestion, **update) -> list[PartSpec]:
    """Return a question's parts with ``update`` applied to every leaf part."""
    return [
        part.model_copy(update={"sub_parts": [s.model_copy(update=update) for s in part.sub_parts]})
        if part.sub_parts
        else part.model_copy(update=update)
        for part in question.parts
    ]


def test_saved_mock_exam_scores_full_marks(exam_evidence: MockExamEvidence) -> None:
    """The offline mock exam is complete, structured, verified, grounded, original and Hebrew."""
    scores = score_mock_exam(exam_evidence)
    assert set(scores) == set(MockExamMetric)
    assert set(scores.values()) == {1.0}


def test_a_valid_partial_exam_keeps_its_structure(exam_evidence: MockExamEvidence) -> None:
    """Three of four questions with the lowered total and cap: 0.75 complete, structure intact."""
    exam = exam_evidence.exam
    assert exam is not None
    dropped = exam_evidence.template.questions[2]
    total = exam.total_points - template_question_points(dropped)
    partial = replace(
        exam_evidence,
        exam=exam.model_copy(update={"total_points": total, "cap_points": min(100.0, total)}),
        questions=[q for q in exam_evidence.questions if q.template_question_id != dropped.id],
    )

    scores = score_mock_exam(partial)

    assert scores[MockExamMetric.COMPLETION_RATE] == 0.75
    assert scores[MockExamMetric.STRUCTURE_MATCH] == 1.0


def test_broken_structure_is_caught(exam_evidence: MockExamEvidence) -> None:
    """Wrong totals or duration, a wrong counting rule, a lost link or a repeat all fail."""
    exam = exam_evidence.exam
    assert exam is not None
    total = replace(exam_evidence, exam=exam.model_copy(update={"total_points": 100.0}))
    duration = replace(exam_evidence, exam=exam.model_copy(update={"duration_minutes": 90}))
    choose = _with_question(exam_evidence, 2, choose_k=None)
    unlinked = _with_question(exam_evidence, 1, shared_stimulus_from_id=None)
    repeated = _with_question(exam_evidence, 3, template_question_id="q3")

    for evidence in (total, duration, choose, unlinked, repeated):
        assert score_mock_exam(evidence)[MockExamMetric.STRUCTURE_MATCH] == 0.0
    assert score_mock_exam(repeated)[MockExamMetric.COMPLETION_RATE] == 0.75


def test_one_bad_grounding_fails_its_question(exam_evidence: MockExamEvidence) -> None:
    """A valid quote on one part cannot hide an invented one on another part."""
    first = exam_evidence.questions[0]
    parts = [
        first.parts[0],
        *(p.model_copy(update={"grounding": INVENTED}) for p in first.parts[1:]),
    ]
    assert first.parts[0].grounding is not None

    scores = score_mock_exam(_with_question(exam_evidence, 0, parts=parts))

    assert scores[MockExamMetric.GROUNDING_RATE] == 0.75


def test_copied_past_exam_wording_is_caught(
    exam_evidence: MockExamEvidence, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A stem lifted from a past exam fails, even when the backend's own limit is broken."""
    monkeypatch.setattr("app.pipelines.mock_exam.checks.NO_COPY_OVERLAP_MAX", 1.0)
    copied = exam_evidence.past_exam_texts[0]
    scores = score_mock_exam(_with_question(exam_evidence, 1, prompt=copied))
    assert scores[MockExamMetric.NO_COPY_PASS_RATE] == 0.75


def test_english_stem_or_parts_are_caught(exam_evidence: MockExamEvidence) -> None:
    """The Hebrew check reads the stem and the part prompts together, so English parts count."""
    first = exam_evidence.questions[0]
    parts = _with_parts(first, prompt=ENGLISH)
    english = score_mock_exam(_with_question(exam_evidence, 0, prompt=ENGLISH, parts=parts))
    long_parts = _with_parts(first, prompt=ENGLISH * 10)
    hebrew_stem = score_mock_exam(_with_question(exam_evidence, 0, parts=long_parts))

    assert english[MockExamMetric.HEBREW_RATE] == 0.75
    assert hebrew_stem[MockExamMetric.HEBREW_RATE] == 0.75


def test_unbuilt_solver_parts_are_caught(exam_evidence: MockExamEvidence) -> None:
    """A solver part needs a key, the solver's final format and the drawn stimulus."""
    first = exam_evidence.questions[0]
    keyless = _with_parts(first, final_key=None)
    unshown = [
        p.model_copy(
            update={
                "stimulus_refs": [],
                "sub_parts": [s.model_copy(update={"stimulus_refs": []}) for s in p.sub_parts],
            }
        )
        for p in first.parts
    ]

    for parts in (keyless, unshown):
        scores = score_mock_exam(_with_question(exam_evidence, 0, parts=parts))
        assert 0.0 < scores[MockExamMetric.SOLVER_VERIFIED_RATE] < 1.0


def test_a_wrong_solver_key_is_caught(exam_evidence: MockExamEvidence) -> None:
    """A key in the right format with the wrong value fails its part: one of six here."""
    first = exam_evidence.questions[0]
    wrong = NumberFinalKey(format=FinalFormat.NUMBER, value=-1)
    parts = [
        part.model_copy(
            update={
                "sub_parts": [
                    s.model_copy(update={"final_key": wrong})
                    if s.final_format == FinalFormat.NUMBER
                    else s
                    for s in part.sub_parts
                ]
            }
        )
        for part in first.parts
    ]

    scores = score_mock_exam(_with_question(exam_evidence, 0, parts=parts))

    assert scores[MockExamMetric.SOLVER_VERIFIED_RATE] == pytest.approx(5 / 6)


def test_missing_exam_scores_zero(exam_evidence: MockExamEvidence) -> None:
    """No saved exam fails every metric."""
    empty = score_mock_exam(replace(exam_evidence, exam=None, questions=[]))
    assert set(empty.values()) == {0.0}
