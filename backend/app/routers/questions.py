"""Practice questions and graded attempts."""

from collections.abc import Iterable, Sequence
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, Response
from fastapi import status as http_status
from kitzur_contracts.questions import AnswerType, leaf_parts
from kitzur_contracts.stimuli import Stimulus
from sqlalchemy import case, func
from sqlalchemy.sql.elements import Label
from sqlmodel import Session, col, select

from app import messages
from app.deps import (
    PAGE_SIZE_DEFAULT,
    ItemId,
    ItemIdQuery,
    Limit,
    Offset,
    SessionDep,
    WriteSessionDep,
    get_or_404,
    lecture_in_course,
    refuse_demo,
)
from app.job_payloads import GeneratePracticeInput, GeneratePracticeJobPublic
from app.job_submit import JOB_RESPONSES, SubmitJob
from app.models.attempt import Attempt
from app.models.common import saved_id
from app.models.course import Course
from app.models.job import JobKind
from app.models.lecture import Lecture
from app.models.question import (
    GeneratePracticeCreate,
    PracticeLectureCount,
    PracticeSummary,
    Question,
    QuestionCreate,
    QuestionDetail,
    QuestionPublic,
    to_detail,
    to_public,
)
from app.question_build import build_question, detach_dependents
from app.queue.enqueue import JobRequest

router = APIRouter(tags=["questions"])

# A practice round stays short enough to finish in one sitting.
PRACTICE_COUNT_MAX = 50
PRACTICE_COUNT_DEFAULT = 10
# Accuracy is a ratio from 0 to 1, so three decimals keep a tenth of a percent.
ACCURACY_DECIMALS = 3
PracticeCount = Annotated[int, Query(ge=1, le=PRACTICE_COUNT_MAX)]
PracticeQuestionIds = Annotated[list[ItemId] | None, Query(max_length=PRACTICE_COUNT_MAX)]


def attempt_count_column() -> Label[int]:
    """Correlated subquery counting the attempts of the outer Question row.

    Returns:
        A labeled scalar subquery usable in select() and order_by().
    """
    return (
        select(func.count(col(Attempt.id)))
        .where(Attempt.question_id == Question.id)
        .scalar_subquery()
        .label("attempt_count")
    )


def filtered(
    rows: Iterable[tuple[Question, int]], answer_type: AnswerType | None
) -> list[tuple[Question, int]]:
    """Keep the questions with at least one part of ``answer_type`` (all when None).

    Developer note: answer types live inside the ``parts`` JSON, so this filter runs in Python
    on one course's questions (dozens to hundreds of rows), not in SQL.
    """
    if answer_type is None:
        return list(rows)
    return [
        (question, count)
        for question, count in rows
        if any(leaf.answer_type == answer_type for leaf in leaf_parts(question.parts))
    ]


def stimuli_of(session: Session, questions: Sequence[Question]) -> dict[int, list[Stimulus]]:
    """Load the stimuli each question shares, keyed by the shared question's id."""
    ids = {q.shared_stimulus_from_id for q in questions if q.shared_stimulus_from_id is not None}
    if not ids:
        return {}
    sources = session.exec(select(Question).where(col(Question.id).in_(ids)))
    return {saved_id(source.id, "Question"): source.stimuli for source in sources}


@router.post(
    "/courses/{course_id}/questions",
    response_model=QuestionDetail,
    status_code=http_status.HTTP_201_CREATED,
)
def create_question(
    course_id: ItemId, body: QuestionCreate, session: WriteSessionDep
) -> QuestionDetail:
    """Add a question to a course, optionally linked to one of its lectures."""
    get_or_404(session, Course, course_id)
    question = build_question(session, course_id, body)
    session.add(question)
    session.commit()
    session.refresh(question)
    return to_detail(question, 0)


@router.get("/courses/{course_id}/questions", response_model=list[QuestionDetail])
def list_questions(
    course_id: ItemId,
    session: SessionDep,
    lecture_id: ItemIdQuery = None,
    answer_type: AnswerType | None = None,
    limit: Limit = PAGE_SIZE_DEFAULT,
    offset: Offset = 0,
) -> list[QuestionDetail]:
    """List a course's questions with their keys, for review."""
    get_or_404(session, Course, course_id)
    query = select(Question, attempt_count_column()).where(Question.course_id == course_id)
    if lecture_id is not None:
        query = query.where(Question.lecture_id == lecture_id)
    rows = filtered(session.exec(query.order_by(col(Question.id))), answer_type)
    return [to_detail(q, n) for q, n in rows[offset : offset + limit]]


@router.get("/courses/{course_id}/practice", response_model=list[QuestionPublic])
def practice_session(
    course_id: ItemId,
    session: SessionDep,
    count: PracticeCount = PRACTICE_COUNT_DEFAULT,
    lecture_id: ItemIdQuery = None,
    answer_type: AnswerType | None = None,
    question_id: PracticeQuestionIds = None,
) -> list[QuestionPublic]:
    """Pick questions for a practice session, least practiced first, keys stripped.

    ``question_id`` (repeatable) limits the pick to those questions of the course, so a finished
    generation can open exactly the questions it wrote; ids that no longer exist are left out.

    Developer note: ordering by attempt count and then random() means a new
    session covers unseen questions before repeating any, while ties are
    shuffled so two sessions do not look identical.
    """
    get_or_404(session, Course, course_id)
    if lecture_id is not None:
        lecture_in_course(session, course_id, lecture_id)
    attempts = attempt_count_column()
    query = select(Question, attempts).where(Question.course_id == course_id)
    if lecture_id is not None:
        query = query.where(Question.lecture_id == lecture_id)
    if question_id is not None:
        query = query.where(col(Question.id).in_(question_id))
    rows = filtered(session.exec(query.order_by(attempts, func.random())), answer_type)[:count]
    shared = stimuli_of(session, [q for q, _ in rows])
    return [to_public(q, n, shared.get(q.shared_stimulus_from_id or 0, [])) for q, n in rows]


@router.post(
    "/courses/{course_id}/practice/generate",
    status_code=http_status.HTTP_202_ACCEPTED,
    response_model=GeneratePracticeJobPublic,
    responses={
        http_status.HTTP_404_NOT_FOUND: {},
        http_status.HTTP_409_CONFLICT: {},
        http_status.HTTP_422_UNPROCESSABLE_CONTENT: {},
        **JOB_RESPONSES,
    },
)
def generate_practice(
    course_id: ItemId,
    body: GeneratePracticeCreate,
    session: SessionDep,
    submit_job: SubmitJob,
) -> GeneratePracticeJobPublic:
    """Enqueue a job that writes new practice questions from a lecture of the course.

    Raises:
        HTTPException: 404 unknown course or a lecture outside it, 422 a lecture without
            transcript segments.
        JobActive: The course already generates practice questions (409).
        AIServiceUnavailable: The AI service is down (503).
        QueueFull: The queue is full (429).
    """
    get_or_404(session, Course, course_id)
    if body.lecture_id is not None:
        lecture = lecture_in_course(session, course_id, body.lecture_id)
        if not lecture.segments:
            raise HTTPException(
                http_status.HTTP_422_UNPROCESSABLE_CONTENT,
                messages.LECTURE_NO_SEGMENTS.format(lecture_id=body.lecture_id),
            )
    else:
        lectures = session.exec(select(Lecture).where(Lecture.course_id == course_id)).all()
        if not any(lecture.segments for lecture in lectures):
            raise HTTPException(
                http_status.HTTP_422_UNPROCESSABLE_CONTENT,
                messages.NO_LECTURES_TO_PRACTICE.format(course_id=course_id),
            )
    job = submit_job(
        JobRequest(
            JobKind.GENERATE_PRACTICE,
            GeneratePracticeInput.model_validate(body.model_dump()),
            course_id=course_id,
            one_per_course=True,
        )
    )
    return GeneratePracticeJobPublic.model_validate(job, from_attributes=True)


@router.get("/courses/{course_id}/practice/summary", response_model=PracticeSummary)
def practice_summary(
    course_id: ItemId, session: SessionDep, lecture_id: ItemIdQuery = None
) -> PracticeSummary:
    """Totals over every attempt in a course, or only on one lecture's questions."""
    get_or_404(session, Course, course_id)
    scope = [col(Question.course_id) == course_id]
    if lecture_id is not None:
        lecture_in_course(session, course_id, lecture_id)
        scope.append(col(Question.lecture_id) == lecture_id)
    questions = session.exec(select(func.count(col(Question.id))).where(*scope)).one()
    attempted, attempts, correct = session.exec(
        select(
            func.count(func.distinct(Attempt.question_id)),
            func.count(col(Attempt.id)),
            func.coalesce(func.sum(case((col(Attempt.correct), 1), else_=0)), 0),
        )
        .join(Question, col(Question.id) == Attempt.question_id)
        .where(*scope)
    ).one()
    return PracticeSummary(
        questions=questions,
        attempted_questions=attempted,
        attempts=attempts,
        correct_attempts=correct,
        accuracy=round(correct / attempts, ACCURACY_DECIMALS) if attempts else None,
    )


@router.get("/courses/{course_id}/practice/counts", response_model=list[PracticeLectureCount])
def practice_counts(course_id: ItemId, session: SessionDep) -> list[PracticeLectureCount]:
    """Count a course's questions per lecture and answer type; lectures without any are absent."""
    get_or_404(session, Course, course_id)
    by_lecture: dict[int | None, PracticeLectureCount] = {}
    for question in session.exec(select(Question).where(Question.course_id == course_id)):
        row = by_lecture.setdefault(
            question.lecture_id,
            PracticeLectureCount(
                lecture_id=question.lecture_id,
                questions=0,
                answer_types=dict.fromkeys(AnswerType, 0),
            ),
        )
        row.questions += 1
        for answer_type in {leaf.answer_type for leaf in leaf_parts(question.parts)}:
            row.answer_types[answer_type] += 1
    return list(by_lecture.values())


@router.get("/questions/{question_id}", response_model=QuestionDetail)
def read_question(question_id: ItemId, session: SessionDep) -> QuestionDetail:
    """Return one question with its keys."""
    question = get_or_404(session, Question, question_id)
    count = session.exec(
        select(func.count(col(Attempt.id))).where(Attempt.question_id == question_id)
    ).one()
    return to_detail(question, count)


@router.delete(
    "/questions/{question_id}",
    status_code=http_status.HTTP_204_NO_CONTENT,
    responses={http_status.HTTP_403_FORBIDDEN: {}},
)
def delete_question(question_id: ItemId, session: WriteSessionDep) -> Response:
    """Delete a question and its attempts; questions sharing its stimuli get copies of them."""
    question = get_or_404(session, Question, question_id)
    refuse_demo(question)
    detach_dependents(session, question)
    session.delete(question)
    session.commit()
    return Response(status_code=http_status.HTTP_204_NO_CONTENT)
