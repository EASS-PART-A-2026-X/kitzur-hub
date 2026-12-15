"""The ask-the-lecture suite: each question through the real ``ask_lecture`` pipeline."""

from app.ai_client import LECTURE_ANSWER_PATH
from app.job_payloads import AskLectureInput, AskLectureResult
from app.models.job import JobKind
from kitzur_contracts.ai_stream import LectureAnswerRequest

from evals import messages
from evals.datasets import load_cases
from evals.harness import CaseFailed, CourseDb, EvalEnv, attempt, case_transport, course_db, run_job
from evals.scoring import AskEvidence, lectures_shown, score_ask
from evals.transport import CaseKey, CaseTransport
from evals.types import AskCase, CaseResult, CourseSpec, SuiteName

CASES_FILE = "ask_cases.json"


def excerpts_sent(transport: CaseTransport) -> list[str]:
    """Return the excerpt texts of every grounded answer request the pipeline sent."""
    return [
        segment.text
        for request in transport.sent
        if request.url.path == LECTURE_ANSWER_PATH
        for segment in LectureAnswerRequest.model_validate_json(request.content).segments
    ]


def _ask(env: EvalEnv, db: CourseDb, case: AskCase) -> tuple[AskLectureResult, list[str]]:
    """Run the question as a job; return the answer and the excerpts the model was shown.

    Raises:
        CaseFailed: The job failed or produced no answer.
    """
    with case_transport(env, CaseKey(SuiteName.ASK, case.id)) as transport:
        done = run_job(
            db, JobKind.ASK_LECTURE, AskLectureInput(question=case.question), transport, env.ai_url
        )
    if not isinstance(done.result, AskLectureResult):
        raise CaseFailed(messages.NO_ASK_RESULT)
    return done.result, excerpts_sent(transport)


def run_ask(env: EvalEnv, course: CourseSpec) -> list[CaseResult]:
    """Run and score every ask-the-lecture case of a course.

    Args:
        env: How to reach the AI service.
        course: The course.

    Returns:
        One result per case.
    """
    results: list[CaseResult] = []
    for case in load_cases(course, CASES_FILE, AskCase):
        with course_db(course, case.id, exams=[]) as db:
            outcome, error = attempt(lambda db=db, case=case: _ask(env, db, case))
            segments = db.segment_texts()
            answer, excerpts = outcome or (None, [])
            evidence = AskEvidence(
                result=answer,
                shown_lectures=lectures_shown(excerpts, segments, db.lecture_files),
                segments=segments,
            )
        results.append(CaseResult(case.id, course.slug, score_ask(case, evidence), error))
    return results
