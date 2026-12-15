"""The mock exam suite: a confirmed template through the real ``generate_mock_exam`` pipeline."""

from app.job_payloads import GenerateMockExamInput
from app.models.job import JobKind
from app.models.mock_exam import MockExam, MockExamQuestion
from kitzur_contracts.templates import ExamTemplateSpec
from sqlmodel import Session, col, select

from evals import ROOT, messages
from evals.datasets import UTF8, load_cases
from evals.harness import (
    CaseFailed,
    CourseDb,
    EvalEnv,
    attempt,
    case_transport,
    course_db,
    past_exam_texts,
    run_job,
)
from evals.scoring_exam import MockExamEvidence, score_mock_exam
from evals.transport import CaseKey
from evals.types import CaseResult, CourseSpec, MockExamCase, SuiteName

CASES_FILE = "mock_exam_cases.json"


def generate_exam(
    env: EvalEnv, db: CourseDb, case: MockExamCase
) -> tuple[MockExam, list[MockExamQuestion]]:
    """Run the generation job and read back the exam and its questions in position order.

    Raises:
        CaseFailed: The job failed or saved no exam.
    """
    with case_transport(env, CaseKey(SuiteName.MOCK_EXAM, case.id)) as transport:
        run_job(db, JobKind.GENERATE_MOCK_EXAM, GenerateMockExamInput(), transport, env.ai_url)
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


def run_mock_exam(env: EvalEnv, course: CourseSpec) -> list[CaseResult]:
    """Run and score every mock exam case of a course.

    Args:
        env: How to reach the AI service.
        course: The course.

    Returns:
        One result per case.
    """
    results: list[CaseResult] = []
    past = past_exam_texts(course)
    for case in load_cases(course, CASES_FILE, MockExamCase):
        template = ExamTemplateSpec.model_validate_json((ROOT / case.template).read_text(UTF8))
        with course_db(course, case.id, case.past_exams, case.template) as db:
            outcome, error = attempt(lambda db=db, case=case: generate_exam(env, db, case))
            exam, questions = outcome or (None, [])
            evidence = MockExamEvidence(template, exam, questions, db.segment_texts(), past)
        results.append(CaseResult(case.id, course.slug, score_mock_exam(evidence), error))
    return results
