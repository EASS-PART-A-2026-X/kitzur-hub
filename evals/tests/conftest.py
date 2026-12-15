"""Shared fixtures: no network, and a real mock exam generated offline from its recording."""

from collections.abc import Iterator

import httpx
import pytest

from evals.datasets import RECORDINGS, load_cases, load_courses
from evals.harness import EvalEnv, open_env
from evals.mock_exam_eval import CASES_FILE, mock_exam_evidence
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
def offline_env() -> Iterator[EvalEnv]:
    """An offline run environment replaying the committed recordings."""
    with open_env(lambda key: ReplayTransport.load(key, RECORDINGS), OFFLINE_URL) as env:
        yield env


@pytest.fixture(scope="session")
def exam_evidence(offline_env: EvalEnv) -> MockExamEvidence:
    """Replay the committed Algorithms 1 mock exam case and return what it saved."""
    [course] = load_courses(COURSE)
    [case] = load_cases(course, CASES_FILE, MockExamCase)
    evidence, error = mock_exam_evidence(offline_env, course, case)
    assert error is None, error
    return evidence
