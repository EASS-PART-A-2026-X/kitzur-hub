"""The mock exam suite: a confirmed template through the real ``generate_mock_exam`` pipeline."""

from app.job_payloads import GenerateMockExamInput
from app.models.job import JobKind
from app.models.mock_exam import MockExam, MockExamQuestion
from kitzur_contracts.templates import ExamTemplateSpec
from sqlmodel import Session, col, select

from evals import ROOT, messages
from evals.datasets import load_cases
from evals.harness import (
    CaseFailed,
    CaseSetup,
    CourseDb,
    EvalEnv,
    attempt,
    case_transport,
    course_db,
    run_job,
)
from evals.recording_files import RecordingKey
from evals.scoring_exam import MockExamEvidence, score_mock_exam
from evals.seeding import past_exam_texts
from evals.types import UTF8, CaseResult, CourseSpec, MockExamCase, SuiteName

CASES_FILE = "mock_exam_cases.json"


def generate_exam(
    env: EvalEnv, db: CourseDb, case: MockExamCase
) -> tuple[MockExam, list[MockExamQuestion]]:
    """Run the generation job and read back the exam and its questions in position order.

    Raises:
        CaseFailed: The job failed or saved no exam.
    """
    with case_transport(env, RecordingKey(SuiteName.MOCK_EXAM, case.id)) as transport:
        run_job(env, db, JobKind.GENERATE_MOCK_EXAM, GenerateMockExamInput(), transport)
    with Session(db.engine) as session:
        exam = session.exec(select(MockExam)).first()
        if exam is None:
            raise CaseFailed(messages.NO_EXAM_SAVED)
        questions = session.exec(
            select(MockExamQuestion)
            .where(MockExamQuestion.mock_exam_id == exam.id)
            .order_by(col(MockExamQuestion.position))
        )
        return exam, list(questions)


def mock_exam_evidence(
    env: EvalEnv, course: CourseSpec, case: MockExamCase
) -> tuple[MockExamEvidence, str | None]:
    """Generate one case's exam on a copy of the course; return the evidence and any error."""
    template = ExamTemplateSpec.model_validate_json((ROOT / case.template).read_text(UTF8))
    past = past_exam_texts(course)

    def generate() -> MockExamEvidence:
        """Run the case and collect what the scorer reads."""
        with course_db(env, course, CaseSetup(case.id, case.past_exams, case.template)) as db:
            exam, questions = generate_exam(env, db, case)
            return MockExamEvidence(template, exam, questions, db.segments(), past)

    evidence, error = attempt(generate)
    return evidence or MockExamEvidence(template, None, [], {}, past), error


def run_mock_exam(env: EvalEnv, course: CourseSpec) -> list[CaseResult]:
    """Run and score every mock exam case of a course.

    Args:
        env: How to reach the AI service.
        course: The course.

    Returns:
        One result per case.
    """
    results: list[CaseResult] = []
    for case in load_cases(course, CASES_FILE, MockExamCase):
        evidence, error = mock_exam_evidence(env, course, case)
        results.append(CaseResult(case.id, course.slug, score_mock_exam(evidence), error))
    return results
