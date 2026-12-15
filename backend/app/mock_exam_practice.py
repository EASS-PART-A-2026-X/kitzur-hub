"""Copy one part of a mock exam question into the practice question bank."""

from kitzur_contracts.questions import PartSpec, leaf_parts, stimulus_refs

from app.models.mock_exam import MockExamQuestion
from app.models.question import QuestionCreate


def practice_copy(
    question: MockExamQuestion, parent: MockExamQuestion | None, part: PartSpec
) -> QuestionCreate:
    """Build a practice question from one top-level part of a mock exam question.

    The copy keeps the question's stem and topic, the part with its sub-parts, keys and
    groundings, and only the stimuli that part shows (its own question's or the shared
    parent's). It is linked to a lecture when every grounded leaf cites the same one.

    Args:
        question: The mock exam question.
        parent: The question it shares stimuli with, if any.
        part: The chosen top-level part.

    Returns:
        The practice question body.
    """
    refs = stimulus_refs([part])
    shown = [*([] if parent is None else parent.stimuli), *question.stimuli]
    lectures = {
        leaf.grounding.lecture_id
        for leaf in leaf_parts([part])
        if leaf.grounding is not None and leaf.grounding.lecture_id is not None
    }
    return QuestionCreate(
        prompt=question.prompt,
        topic=question.topic,
        lecture_id=next(iter(lectures)) if len(lectures) == 1 else None,
        stimuli=[stimulus for stimulus in shown if stimulus.id in refs],
        parts=[part],
    )
