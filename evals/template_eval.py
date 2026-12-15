"""The template extraction suite: past exams through the real ``extract_template`` pipeline."""

from app.job_payloads import ExtractTemplateInput
from app.models.exam_template import ExamTemplate
from app.models.job import JobKind
from kitzur_contracts.templates import ExamTemplateSpec
from sqlmodel import Session, select

from evals import ROOT, messages
from evals.datasets import load_cases
from evals.harness import (
    CaseFailed,
    CaseSetup,
    EvalEnv,
    attempt,
    case_transport,
    course_db,
    run_job,
)
from evals.recording_files import RecordingKey
from evals.scoring_template import score_template
from evals.types import UTF8, CaseResult, CourseSpec, SuiteName, TemplateCase

CASES_FILE = "template_cases.json"


def _extract(env: EvalEnv, course: CourseSpec, case: TemplateCase) -> ExamTemplateSpec:
    """Run the extraction job on a copy of the course and read back the template it saved.

    Developer note: extraction does not search, so the course template is not embedded.

    Raises:
        CaseFailed: The job failed or saved no template.
    """
    setup = CaseSetup(case.id, case.past_exams, embedded=False)
    with course_db(env, course, setup) as db:
        with case_transport(env, RecordingKey(SuiteName.TEMPLATE, case.id)) as transport:
            run_job(env, db, JobKind.EXTRACT_TEMPLATE, ExtractTemplateInput(), transport)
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
        actual, error = attempt(lambda case=case: _extract(env, course, case))
        results.append(CaseResult(case.id, course.slug, score_template(actual, expected), error))
    return results
