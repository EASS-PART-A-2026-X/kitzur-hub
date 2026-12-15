"""Copy one part of a mock exam question into the practice question bank."""

from kitzur_contracts.limits import MAX_STIMULI
from kitzur_contracts.questions import PartSpec, leaf_parts, stimulus_refs
from sqlmodel import Session

from app import messages
from app.models.lecture import Lecture
from app.models.mock_exam import MockExamQuestion
from app.models.question import QuestionCreate
from app.question_build import QuestionInvalid


def _lecture_id(session: Session, part: PartSpec) -> int | None:
    """Return the one lecture every grounding of a part cites, if it still exists.

    Developer note: a container part may carry its own grounding next to its sub-parts', so
    both count. A lecture deleted since the exam was generated links to nothing, so the copy is
    left unlinked rather than failing.
    """
    lectures = {
        item.grounding.lecture_id
        for item in (part, *leaf_parts([part]))
        if item.grounding is not None and item.grounding.lecture_id is not None
    }
    if len(lectures) != 1:
        return None
    lecture_id = next(iter(lectures))
    return lecture_id if session.get(Lecture, lecture_id) is not None else None


def practice_copy(
    session: Session, question: MockExamQuestion, parent: MockExamQuestion | None, part: PartSpec
) -> QuestionCreate:
    """Build a practice question from one top-level part of a mock exam question.

    The copy keeps the question's stem and topic, the part with its sub-parts, keys and
    groundings, and only the stimuli that part shows (its own question's or the shared
    parent's). It is linked to a lecture when every grounding cites the same existing one.

    Args:
        session: Open session, to check that the linked lecture still exists.
        question: The mock exam question.
        parent: The question it shares stimuli with, if any.
        part: The chosen top-level part.

    Returns:
        The practice question body.

    Raises:
        QuestionInvalid: The part shows more stimuli than a practice question holds.
    """
    refs = stimulus_refs([part])
    shown = [*([] if parent is None else parent.stimuli), *question.stimuli]
    stimuli = [stimulus for stimulus in shown if stimulus.id in refs]
    if len(stimuli) > MAX_STIMULI:
        raise QuestionInvalid(
            messages.PRACTICE_TOO_MANY_STIMULI.format(limit=MAX_STIMULI, count=len(stimuli))
        )
    return QuestionCreate(
        prompt=question.prompt,
        topic=question.topic,
        lecture_id=_lecture_id(session, part),
        stimuli=stimuli,
        parts=[part],
    )
