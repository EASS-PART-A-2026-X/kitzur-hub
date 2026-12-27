"""Copy one part of a mock exam question into the practice question bank."""

from kitzur_contracts.enums import QuestionSource
from kitzur_contracts.limits import MAX_STIMULI, QUESTION_PROMPT_MAX
from kitzur_contracts.questions import PartGrounding, PartSpec, stimulus_refs
from kitzur_contracts.quotes import grounded_quote
from kitzur_contracts.stimuli import Stimulus
from sqlmodel import Session, col, select

from app import messages
from app.mock_exams.choice_rule import without_choice_rule
from app.mock_exams.visibility import shared_stimuli
from app.models.lecture import Lecture
from app.models.mock_exam import MockExamQuestion
from app.models.question import Question, QuestionCreate
from app.question_build import QuestionInvalid

# Between the scenario of an earlier question and the text of the one that builds on it.
_PROMPT_JOIN = "\n\n"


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


def _own_prompt(question: MockExamQuestion) -> str:
    """Return a question's text without its "answer k of the parts" rule, empty if only that."""
    if question.choose_k is None:
        return question.prompt
    return without_choice_rule(question.prompt)


def _standalone_prompt(question: MockExamQuestion, by_id: dict[int, MockExamQuestion]) -> str:
    """Return the text one part needs when its exam is not around it.

    Developer note: a question that builds on an earlier one says "continuing the bakery
    scenario", and the scenario is that earlier question's text. An earlier text that would
    pass the length limit is left out, so a long exam can still be saved.
    """
    text = _own_prompt(question) or question.topic
    source = question.shared_stimulus_from_id
    while source is not None and (parent := by_id.get(source)) is not None:
        joined = _PROMPT_JOIN.join(filter(None, [_own_prompt(parent), text]))
        if len(joined) > QUESTION_PROMPT_MAX:
            break
        text = joined
        source = parent.shared_stimulus_from_id
    return text


def _shown_stimuli(
    question: MockExamQuestion, shared: list[Stimulus], part: PartSpec
) -> list[Stimulus]:
    """Return the data a part needs: what it refers to, and what is meant for the whole question.

    Developer note: a part that refers to nothing may still lean on the shared scenario ("adapt
    the recurrence"), so it takes the shared data. Data only a sibling part refers to stays out.

    Raises:
        QuestionInvalid: The part refers to more stimuli than a practice question holds.
    """
    refs = stimulus_refs([part])
    if len(refs) > MAX_STIMULI:
        raise QuestionInvalid(
            messages.PRACTICE_TOO_MANY_STIMULI.format(limit=MAX_STIMULI, count=len(refs))
        )
    sibling_refs = stimulus_refs(question.parts)
    general = [stimulus.id for stimulus in question.stimuli if stimulus.id not in sibling_refs]
    if not refs:
        general = [*(stimulus.id for stimulus in shared), *general]
    shown = refs | set(general[: MAX_STIMULI - len(refs)])
    return [stimulus for stimulus in [*shared, *question.stimuli] if stimulus.id in shown]


def practice_copy(
    session: Session,
    course_id: int,
    question: MockExamQuestion,
    by_id: dict[int, MockExamQuestion],
    part: PartSpec,
) -> QuestionCreate:
    """Build a practice question from one top-level part of a mock exam question.

    The copy stands on its own: the text of the questions this one builds on comes first, a
    rule about choosing between parts is dropped (one part is left), and the data the part
    needs comes along. The part keeps its sub-parts, keys and groundings. A grounding in a
    lecture deleted since the exam was generated is cleared, and the copy is linked to a
    lecture when every grounding left cites the same one.

    Args:
        session: Open session, to check that the cited lectures still exist.
        course_id: The exam's course.
        question: The mock exam question.
        by_id: Every question of the exam, by id.
        part: The chosen top-level part.

    Returns:
        The practice question body.

    Raises:
        QuestionInvalid: The part refers to more stimuli than a practice question holds.
    """
    stimuli = _shown_stimuli(question, shared_stimuli(question, by_id), part)
    copied = _with_live_groundings(session, course_id, part)
    return QuestionCreate(
        prompt=_standalone_prompt(question, by_id),
        topic=question.topic,
        lecture_id=_lecture_id(copied),
        stimuli=stimuli,
        parts=[copied],
    )


def _without_groundings(part: PartSpec) -> PartSpec:
    """Return a part and its sub-parts without their lecture links."""
    return part.model_copy(
        update={"grounding": None, "sub_parts": [_without_groundings(s) for s in part.sub_parts]}
    )


def saved_copy(session: Session, course_id: int, copied: QuestionCreate) -> Question | None:
    """Return the practice question an earlier save of the same exam part made, if any.

    Developer note: practice questions have no edit route, so a copy still equals its part.
    Groundings are left out: one is cleared from a new copy once its lecture is deleted.

    Args:
        session: Open session.
        course_id: The exam's course.
        copied: The copy ``practice_copy`` built.

    Returns:
        The oldest matching question saved from a mock exam, or None.
    """
    candidates = session.exec(
        select(Question)
        .where(
            Question.course_id == course_id,
            Question.source == QuestionSource.MOCK_EXAM,
            Question.prompt == copied.prompt,
        )
        .order_by(col(Question.id))
    )
    parts = [_without_groundings(part) for part in copied.parts]
    return next(
        (
            row
            for row in candidates
            if row.stimuli == copied.stimuli
            and [_without_groundings(part) for part in row.parts] == parts
        ),
        None,
    )
