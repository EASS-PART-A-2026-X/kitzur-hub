"""Shared fixtures: a real mock exam, generated offline from the committed recording."""

import httpx
import pytest
from kitzur_contracts.templates import ExamTemplateSpec

from evals import ROOT
from evals.datasets import RECORDINGS, load_cases, load_courses
from evals.harness import EvalEnv, course_db, past_exam_texts
from evals.mock_exam_eval import CASES_FILE, generate_exam
from evals.scoring_exam import MockExamEvidence
from evals.transport import ReplayTransport
from evals.types import MockExamCase

COURSE = "algorithms-1"
OFFLINE_URL = "http://replay.invalid"


@pytest.fixture(autouse=True)
def no_network(monkeypatch: pytest.MonkeyPatch) -> None:
    """Refuse every real HTTP connection, as an unreachable host would (hard rule 6)."""

    def refuse(_transport: httpx.HTTPTransport, request: httpx.Request) -> httpx.Response:
        """Fail the connection without touching the network."""
        raise httpx.ConnectError("network is blocked in tests", request=request)

    monkeypatch.setattr("httpx.HTTPTransport.handle_request", refuse)


@pytest.fixture(scope="session")
def exam_evidence() -> MockExamEvidence:
    """Replay the committed Algorithms 1 mock exam case and return what it saved."""
    [course] = load_courses(COURSE)
    [case] = load_cases(course, CASES_FILE, MockExamCase)
    env = EvalEnv(lambda key: ReplayTransport.load(key, RECORDINGS), OFFLINE_URL)
    template = ExamTemplateSpec.model_validate_json((ROOT / case.template).read_text("utf-8"))
    with course_db(course, case.id, case.past_exams, case.template) as db:
        exam, questions = generate_exam(env, db, case)
        segments = db.segment_texts()
    return MockExamEvidence(template, exam, questions, segments, past_exam_texts(course))
