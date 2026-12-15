"""The template extraction suite: past exams through the real ``extract_template`` pipeline."""

from app.job_payloads import ExtractTemplateInput
from app.models.exam_template import ExamTemplate
from app.models.job import JobKind
from kitzur_contracts.templates import ExamTemplateSpec
from sqlmodel import Session, select

from evals import ROOT, messages
from evals.datasets import UTF8, load_cases
from evals.harness import CaseFailed, CourseDb, EvalEnv, attempt, case_transport, course_db, run_job
from evals.scoring_exam import score_template
from evals.transport import CaseKey
from evals.types import CaseResult, CourseSpec, SuiteName, TemplateCase

CASES_FILE = "template_cases.json"


def _extract(env: EvalEnv, db: CourseDb, case: TemplateCase) -> ExamTemplateSpec:
    """Run the extraction job and read back the template it saved.

    Raises:
        CaseFailed: The job failed or saved no template.
    """
    with case_transport(env, CaseKey(SuiteName.TEMPLATE, case.id)) as transport:
        run_job(db, JobKind.EXTRACT_TEMPLATE, ExtractTemplateInput(), transport, env.ai_url)
    with Session(db.engine) as session:
        row = session.exec(select(ExamTemplate)).first()
    if row is None:
        raise CaseFailed(messages.NO_TEMPLATE_SAVED)
    return row.spec


def run_template(env: EvalEnv, course: CourseSpec) -> list[CaseResult]:
    """Run and score every template extraction case of a course.

    Args:
        env: How to reach the AI service.
        course: The course.

    Returns:
        One result per case.
    """
    results: list[CaseResult] = []
    for case in load_cases(course, CASES_FILE, TemplateCase):
        expected = ExamTemplateSpec.model_validate_json(
            (ROOT / case.expected_template).read_text(UTF8)
        )
        with course_db(course, case.id, case.past_exams) as db:
            actual, error = attempt(lambda db=db, case=case: _extract(env, db, case))
        results.append(CaseResult(case.id, course.slug, score_template(actual, expected), error))
    return results
