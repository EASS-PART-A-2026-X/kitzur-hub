"""Make and remove questions under the rules that need the database.

Every path that saves a question (the API, the seed, later the AI pipelines) goes through
``build_question``, so course membership and shared stimuli are checked in one place.
"""

from kitzur_contracts.messages import LIST_SEPARATOR
from kitzur_contracts.questions import check_refs
from kitzur_contracts.stimuli import duplicates
from sqlmodel import Session, col, select

from app import messages
from app.grading import question_points
from app.models.lecture import Lecture
from app.models.question import Question, QuestionCreate


class QuestionInvalid(ValueError):
    """A question refers to a lecture or question outside its course (answered with a 422)."""


def check_lecture(session: Session, course_id: int, lecture_id: int | None) -> None:
    """Make sure a lecture filter or link points at a lecture of this course.

    Raises:
        QuestionInvalid: The lecture does not exist in this course.
    """
    if lecture_id is None:
        return
    lecture = session.get(Lecture, lecture_id)
    if lecture is None or lecture.course_id != course_id:
        raise QuestionInvalid(
            messages.LINKED_LECTURE_NOT_IN_COURSE.format(lecture_id=lecture_id, course_id=course_id)
        )


def check_shared_stimuli(session: Session, course_id: int, body: QuestionCreate) -> None:
    """Check the stimuli a new question shares, and that its references resolve.

    Raises:
        QuestionInvalid: The shared question is in another course, a stimulus id clashes with a
            shared one, or a part refers to a stimulus neither question has.
    """
    if body.shared_stimulus_from_id is None:
        return
    source = session.get(Question, body.shared_stimulus_from_id)
    if source is None or source.course_id != course_id:
        raise QuestionInvalid(
            messages.SHARED_QUESTION_NOT_IN_COURSE.format(
                question_id=body.shared_stimulus_from_id, course_id=course_id
            )
        )
    clash = duplicates([s.id for s in source.stimuli] + [s.id for s in body.stimuli])
    if clash:
        raise QuestionInvalid(messages.SHARED_STIMULUS_CLASH.format(ids=LIST_SEPARATOR.join(clash)))
    try:
        check_refs(body.parts, {s.id for s in [*source.stimuli, *body.stimuli]})
    except ValueError as error:
        raise QuestionInvalid(str(error)) from error


def build_question(session: Session, course_id: int, body: QuestionCreate) -> Question:
    """Check a new question against its course and make its row (not yet added).

    Args:
        session: Open session.
        course_id: The course the question joins.
        body: The validated body.

    Returns:
        The unsaved row, with ``points`` computed from the parts.

    Raises:
        QuestionInvalid: The question's lecture, shared question or a part's grounding lecture
            is not in the course.
    """
    check_lecture(session, course_id, body.lecture_id)
    check_shared_stimuli(session, course_id, body)
    for part in body.parts:
        for item in (part, *part.sub_parts):
            if item.grounding is not None:
                check_lecture(session, course_id, item.grounding.lecture_id)
    return Question.model_validate(
        body,
        update={"course_id": course_id, "points": question_points(body.parts, body.choose_k)},
    )


def detach_dependents(session: Session, source: Question) -> None:
    """Copy a question's stimuli into every question that shares them, before it is deleted.

    Developer note: a dependent's parts refer to the shared stimuli by id, so dropping only the
    link would leave references to nothing. The copies go first, matching how the practice
    screen orders shared stimuli; an id the dependent already has is kept as its own.

    Args:
        session: Open session; the caller commits together with the delete.
        source: The question about to be deleted.
    """
    dependents = session.exec(
        select(Question).where(col(Question.shared_stimulus_from_id) == source.id)
    ).all()
    for dependent in dependents:
        own = {stimulus.id for stimulus in dependent.stimuli}
        copied = [stimulus for stimulus in source.stimuli if stimulus.id not in own]
        dependent.stimuli = [*copied, *dependent.stimuli]
        dependent.shared_stimulus_from_id = None
        session.add(dependent)
