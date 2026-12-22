"""Copy one part of a mock exam question into the practice question bank."""

from kitzur_contracts.limits import MAX_STIMULI
from kitzur_contracts.questions import PartGrounding, PartSpec, stimulus_refs
from kitzur_contracts.quotes import grounded_quote
from sqlmodel import Session

from app import messages
from app.models.lecture import Lecture
from app.models.mock_exam import MockExamQuestion
from app.models.question import QuestionCreate
from app.question_build import QuestionInvalid


def _still_taught(session: Session, course_id: int, grounding: PartGrounding | None) -> bool:
    """Whether a grounding's quote is still in the segment it names, in a lecture of the course.

    Developer note: SQLite gives a deleted lecture's id to the next one, so an existing row is
    not enough: without the quote, "rewatch 34:10" could open an unrelated lecture.
    """
    if grounding is None or grounding.lecture_id is None or grounding.segment_index is None:
        return False
    lecture = session.get(Lecture, grounding.lecture_id)
    if lecture is None or lecture.course_id != course_id:
        return False
    if grounding.quote is None or grounding.segment_index >= len(lecture.segments):
        return False
    text = lecture.segments[grounding.segment_index].text
    return grounded_quote(grounding.quote, text) is not None


def _with_live_groundings(session: Session, course_id: int, part: PartSpec) -> PartSpec:
    """Return the part and its sub-parts without groundings in a deleted lecture."""
    keep = _still_taught(session, course_id, part.grounding)
    return part.model_copy(
        update={
            "grounding": part.grounding if keep else None,
            "sub_parts": [_with_live_groundings(session, course_id, s) for s in part.sub_parts],
        }
    )


def _lecture_id(part: PartSpec) -> int | None:
    """Return the one lecture every grounding of a part cites, if there is exactly one.

    Developer note: a container part may carry its own grounding next to its sub-parts', so
    both count.
    """
    lectures = {
        item.grounding.lecture_id
        for item in (part, *part.sub_parts)
        if item.grounding is not None and item.grounding.lecture_id is not None
    }
    return next(iter(lectures)) if len(lectures) == 1 else None


def practice_copy(
    session: Session,
    course_id: int,
    question: MockExamQuestion,
    parent: MockExamQuestion | None,
    part: PartSpec,
) -> QuestionCreate:
    """Build a practice question from one top-level part of a mock exam question.

    The copy keeps the question's stem and topic, the part with its sub-parts, keys and
    groundings, and only the stimuli that part shows (its own question's or the shared
    parent's). A grounding in a lecture deleted since the exam was generated is cleared, and the
    copy is linked to a lecture when every grounding left cites the same one.

    Args:
        session: Open session, to check that the cited lectures still exist.
        course_id: The exam's course.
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
    copied = _with_live_groundings(session, course_id, part)
    return QuestionCreate(
        prompt=question.prompt,
        topic=question.topic,
        lecture_id=_lecture_id(copied),
        stimuli=stimuli,
        parts=[copied],
    )
