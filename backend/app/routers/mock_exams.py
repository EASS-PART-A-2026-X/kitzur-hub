"""Mock exams: generate, list, read without keys, delete, and save one part to practice."""

from fastapi import APIRouter, HTTPException, Response
from fastapi import status as http_status
from kitzur_contracts.enums import QuestionSource
from sqlalchemy import func
from sqlmodel import Session, col, select

from app import messages
from app.deps import ItemId, SessionDep, get_or_404
from app.job_payloads import GenerateMockExamInput, JobPublic, job_public
from app.job_submit import JOB_RESPONSES, SubmitJob
from app.mock_exams.practice import practice_copy, saved_copy
from app.mock_exams.visibility import shared_stimuli
from app.models.common import saved_id
from app.models.course import Course
from app.models.job import JobKind
from app.models.mock_exam import ExamAttemptStatus, MockExam, MockExamAttempt, MockExamQuestion
from app.models.mock_exam_schemas import (
    MockExamGenerate,
    MockExamPublic,
    MockExamSummary,
    exam_public,
)
from app.models.question import QuestionPublic, to_public
from app.question_build import build_question
from app.queue.enqueue import JobRequest
from app.routers.exam_templates import find_template
from app.write_lock import begin_write

router = APIRouter(tags=["mock exams"])


def exam_questions(session: Session, exam_id: int) -> list[MockExamQuestion]:
    """Return a mock exam's questions in position order.

    Args:
        session: Open session.
        exam_id: The exam.

    Returns:
        Its questions.
    """
    query = (
        select(MockExamQuestion)
        .where(MockExamQuestion.mock_exam_id == exam_id)
        .order_by(col(MockExamQuestion.position))
    )
    return list(session.exec(query).all())


def read_exam(session: Session, exam_id: int) -> tuple[MockExam, MockExamPublic]:
    """Load a mock exam and build its public view.

    Raises:
        HTTPException: 404 unknown exam.
    """
    exam = get_or_404(session, MockExam, exam_id)
    return exam, exam_public(exam, exam_questions(session, exam_id))


@router.post(
    "/courses/{course_id}/mock-exams/generate",
    status_code=http_status.HTTP_202_ACCEPTED,
    response_model=JobPublic,
    responses={
        http_status.HTTP_404_NOT_FOUND: {},
        http_status.HTTP_409_CONFLICT: {},
        http_status.HTTP_422_UNPROCESSABLE_CONTENT: {},
        **JOB_RESPONSES,
    },
)
def generate_mock_exam(
    course_id: ItemId,
    session: SessionDep,
    submit_job: SubmitJob,
    body: MockExamGenerate | None = None,
) -> JobPublic:
    """Enqueue a job that writes a mock exam from the course's confirmed template.

    Raises:
        HTTPException: 404 unknown course, 422 no template or an unconfirmed one.
        JobActive: A mock exam for this course is already being generated (409).
        AIServiceUnavailable: The AI service is down (503).
        QueueFull: The queue is full (429).
    """
    get_or_404(session, Course, course_id)
    template = find_template(session, course_id)
    if template is None or not template.confirmed:
        raise HTTPException(
            http_status.HTTP_422_UNPROCESSABLE_CONTENT, messages.MOCK_EXAM_NEEDS_TEMPLATE
        )
    job = submit_job(
        JobRequest(
            JobKind.GENERATE_MOCK_EXAM,
            GenerateMockExamInput(title=None if body is None else body.title),
            course_id=course_id,
            one_per_course=True,
        )
    )
    return job_public(job)


@router.get("/courses/{course_id}/mock-exams", response_model=list[MockExamSummary])
def list_mock_exams(course_id: ItemId, session: SessionDep) -> list[MockExamSummary]:
    """List a course's mock exams newest first, with their attempt history in numbers."""
    get_or_404(session, Course, course_id)
    exams = session.exec(
        select(MockExam)
        .where(MockExam.course_id == course_id)
        .order_by(col(MockExam.created_at).desc(), col(MockExam.id).desc())
    ).all()
    if not exams:
        return []
    ids = [saved_id(exam.id, "mock exam") for exam in exams]
    counts = dict(
        session.exec(
            select(MockExamQuestion.mock_exam_id, func.count())
            .where(col(MockExamQuestion.mock_exam_id).in_(ids))
            .group_by(col(MockExamQuestion.mock_exam_id))
        ).all()
    )
    # Only the columns the summary needs: the attempts' JSON answers and results stay unread.
    attempts = session.exec(
        select(
            MockExamAttempt.mock_exam_id,
            MockExamAttempt.id,
            MockExamAttempt.status,
            MockExamAttempt.capped_points,
        )
        .where(col(MockExamAttempt.mock_exam_id).in_(ids))
        .order_by(col(MockExamAttempt.id))
    ).all()
    by_exam: dict[int, list[tuple[int | None, ExamAttemptStatus, float | None]]] = {}
    for exam_id, attempt_id, status, capped in attempts:
        by_exam.setdefault(exam_id, []).append((attempt_id, status, capped))
    summaries = []
    for exam, exam_id in zip(exams, ids, strict=True):
        own = by_exam.get(exam_id, [])
        scores = [capped for _, _, capped in own if capped is not None]
        active = [a_id for a_id, status, _ in own if status == ExamAttemptStatus.IN_PROGRESS]
        summaries.append(
            MockExamSummary(
                id=exam_id,
                course_id=exam.course_id,
                title=exam.title,
                duration_minutes=exam.duration_minutes,
                total_points=exam.total_points,
                cap_points=exam.cap_points,
                question_count=counts.get(exam_id, 0),
                warning_count=len(exam.warnings),
                attempt_count=len(own),
                best_capped_points=max(scores, default=None),
                active_attempt_id=active[-1] if active else None,
                created_at=exam.created_at,
            )
        )
    return summaries


@router.get(
    "/mock-exams/{exam_id}",
    response_model=MockExamPublic,
    responses={http_status.HTTP_404_NOT_FOUND: {}},
)
def read_mock_exam(exam_id: ItemId, session: SessionDep) -> MockExamPublic:
    """Return a mock exam as shown while taking it: no key, solution or rubric."""
    return read_exam(session, exam_id)[1]


@router.delete(
    "/mock-exams/{exam_id}",
    status_code=http_status.HTTP_204_NO_CONTENT,
    responses={http_status.HTTP_404_NOT_FOUND: {}},
)
def delete_mock_exam(exam_id: ItemId, session: SessionDep) -> Response:
    """Delete a mock exam with its questions and attempts."""
    session.delete(get_or_404(session, MockExam, exam_id))
    session.commit()
    return Response(status_code=http_status.HTTP_204_NO_CONTENT)


@router.post(
    "/mock-exams/{exam_id}/questions/{question_id}/parts/{part_id}/save-to-practice",
    status_code=http_status.HTTP_201_CREATED,
    response_model=QuestionPublic,
    responses={http_status.HTTP_404_NOT_FOUND: {}, http_status.HTTP_422_UNPROCESSABLE_CONTENT: {}},
)
def save_part_to_practice(
    exam_id: ItemId, question_id: ItemId, part_id: str, session: SessionDep
) -> QuestionPublic:
    """Copy one top-level part of a mock exam question into the course's practice questions.

    Saving the same part again returns the practice question it already became.

    Raises:
        HTTPException: 404 unknown exam, a question of another exam, or an unknown part.
        QuestionInvalid: 422 when the part shows more stimuli than a practice question holds.
    """
    begin_write(session.connection())
    exam = get_or_404(session, MockExam, exam_id)
    question = session.get(MockExamQuestion, question_id)
    if question is None or question.mock_exam_id != exam_id:
        raise HTTPException(
            http_status.HTTP_404_NOT_FOUND,
            messages.MOCK_EXAM_UNKNOWN_QUESTION.format(exam_id=exam_id, question_id=question_id),
        )
    part = next((p for p in question.parts if p.id == part_id), None)
    if part is None:
        raise HTTPException(
            http_status.HTTP_404_NOT_FOUND,
            messages.MOCK_EXAM_UNKNOWN_PART.format(question_id=question_id, part_id=part_id),
        )
    by_id = {saved_id(q.id, "mock exam question"): q for q in exam_questions(session, exam_id)}
    shared = shared_stimuli(question, by_id)
    copied = practice_copy(session, exam.course_id, question, shared, part)
    existing = saved_copy(session, exam.course_id, copied)
    if existing is not None:
        saved = to_public(existing, len(existing.attempts), [])
        # Nothing to save: free the write lock now, not after the response is sent.
        session.rollback()
        return saved
    row = build_question(session, exam.course_id, copied)
    row.source = QuestionSource.MOCK_EXAM
    session.add(row)
    session.commit()
    session.refresh(row)
    return to_public(row, 0, [])
