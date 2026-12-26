"""Stage 3.8a: how mock exam generation retries, drops and names what it saves."""

from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from kitzur_contracts.mock_exams import ExamWarningCode
from sqlmodel import Session, col, select

from app import messages
from app.job_payloads import GenerateMockExamInput
from app.models.exam_template import ExamTemplate
from app.models.job import JobKind
from app.models.mock_exam import MockExam, MockExamQuestion
from app.pipelines.mock_exam.pipeline import generate_mock_exam
from app.pipelines.registry import Context, JobError
from app.queue.enqueue import JobRequest, claim, enqueue
from app.queue.settings import QueueSettings
from app.queue.transitions import complete
from tests.app_helpers import engine_of
from tests.conftest import FakeClock
from tests.fake_ai import fake, ndjson, use_ai
from tests.mock_exam_helpers import (
    SOLVED,
    SPEC,
    STARTED,
    ExamAI,
    drafts,
    generate,
    generated,
    happy_ai,
    setup_course,
    solved,
)
from tests.queue_helpers import job_events

GENERATE = "/exams/generate-question"
TIMEOUT_SECONDS = 300
VALIDATOR_REASON = "Part q1a1 needs a final_key"
SOLVER_DETAIL = "solver output failed its own schema"


def _rejected(reason: str) -> bytes:
    """Stream a draft the AI service validated, retried and then gave up on."""
    retry = {"type": "validator_retry", "retry": 1, "reason": reason}
    return ndjson(STARTED, retry, {"type": "error", "code": "validation", "detail": "gave up"})


def _solver_failed() -> bytes:
    """Stream an independent solve the AI service gave up on."""
    return ndjson(STARTED, {"type": "error", "code": "validation", "detail": SOLVER_DETAIL})


def _exam(client: TestClient) -> MockExam:
    """Return the only saved mock exam."""
    with Session(engine_of(client)) as session:
        [exam] = session.exec(select(MockExam)).all()
        return exam


def _questions(client: TestClient) -> list[MockExamQuestion]:
    """Return every saved mock exam question in id order."""
    with Session(engine_of(client)) as session:
        return list(session.exec(select(MockExamQuestion).order_by(col(MockExamQuestion.id))))


class _Down:
    """Fake AI service that is healthy but fails every generation with a 503."""

    def __call__(self, request: httpx.Request) -> httpx.Response:
        """Answer the health probe, fail everything else."""
        if request.url.path == "/health":
            return httpx.Response(200, json={"status": "ok"})
        return httpx.Response(503)


def test_ai_outage_retries_the_whole_job(client: TestClient, course_id: int) -> None:
    """An AI outage is not a question failure: the job is scheduled again and nothing is saved."""
    setup_course(client, course_id)
    use_ai(client, _Down())
    response = client.post(f"/courses/{course_id}/mock-exams/generate")
    assert isinstance(client.app, FastAPI)
    assert client.app.state.services.workers.run_once("test-w1") is True

    job = client.get(f"/jobs/{response.json()['id']}").json()
    assert job["status"] == "queued"
    kinds = [kind for _, kind, _ in job_events(engine_of(client), job["id"])]
    assert kinds[-1] == "retry_scheduled" and "question_retried" not in kinds
    with Session(engine_of(client)) as session:
        assert session.exec(select(MockExam)).all() == []


def test_validator_reason_becomes_the_retry_feedback(client: TestClient, course_id: int) -> None:
    """When the AI service gives up on a draft, its last validator reason is sent back."""
    lecture_id = setup_course(client, course_id)
    ai = happy_ai(lecture_id)
    ai.queues[GENERATE].insert(0, _rejected(VALIDATOR_REASON))

    job = generate(client, course_id, ai)

    assert job["status"] == "done"
    assert ai.bodies(GENERATE)[1]["retry_feedback"] == VALIDATOR_REASON


def test_failed_independent_solve_never_reaches_the_generator(
    client: TestClient, course_id: int
) -> None:
    """q2's solver gives up every time: retries name the part, then the part is dropped."""
    lecture_id = setup_course(client, course_id)
    valid = drafts(lecture_id)
    bodies = [generated(valid[q]) for q in ("q1", "q2", "q2", "q2", "q3", "q4")]
    ai = ExamAI(bodies, [_solver_failed()] * 3 + [solved(SOLVED["q3"])])

    job = generate(client, course_id, ai)

    assert job["status"] == "done"
    feedback = [body["retry_feedback"] for body in ai.bodies(GENERATE)[2:4]]
    assert all("could not answer parts q2a" in text for text in feedback)
    assert not any(SOLVER_DETAIL in text for text in feedback)
    q2 = _questions(client)[1]
    assert [part.id for part in q2.parts] == ["q2b"]
    [warning] = _exam(client).warnings
    assert (warning.code, warning.part_id) == (ExamWarningCode.PART_DROPPED_DOUBLE_SOLVE, "q2a")


def test_question_with_no_part_left_is_dropped(client: TestClient, course_id: int) -> None:
    """Every q3 part disagrees on every attempt, so the whole question is dropped."""
    lecture_id = setup_course(client, course_id)
    valid = drafts(lecture_id)
    wrong: list[dict[str, Any]] = [
        {"part_id": "q3a", "answer_type": "final", "final_key": {"format": "number", "value": 4}},
        {"part_id": "q3b", "answer_type": "choice", "chosen_index": 0},
    ]
    bodies = [generated(valid[q]) for q in ("q1", "q2", "q3", "q3", "q3", "q4")]
    ai = ExamAI(bodies, [solved(SOLVED["q2"]), *[solved(wrong)] * 3])

    job = generate(client, course_id, ai)

    assert job["status"] == "done"
    assert [q.template_question_id for q in _questions(client)] == ["q1", "q2", "q4"]
    dropped = [w for w in _exam(client).warnings if w.question_id == "q3"]
    assert dropped[0].code == ExamWarningCode.QUESTION_DROPPED_VERIFICATION
    assert "Every part of the question failed" in dropped[0].detail


def test_custom_title_then_numbered_default(client: TestClient, course_id: int) -> None:
    """A custom title is kept; the next exam without one is numbered after the existing ones."""
    lecture_id = setup_course(client, course_id)
    url = f"/courses/{course_id}/mock-exams/generate"
    assert isinstance(client.app, FastAPI)
    workers = client.app.state.services.workers
    for body in ({"title": "Practice run"}, None):
        use_ai(client, happy_ai(lecture_id))
        assert client.post(url, json=body).status_code == 202
        assert workers.run_once("test-w1") is True

    titles = [exam["title"] for exam in client.get(f"/courses/{course_id}/mock-exams").json()]
    assert titles == ["מבחן לדוגמה #2", "Practice run"]


def test_template_unconfirmed_while_queued_fails_the_job(
    client: TestClient, course_id: int
) -> None:
    """An edit after the enqueue leaves nothing reviewed to generate from: no AI call, no exam."""
    lecture_id = setup_course(client, course_id)
    engine, clock, settings = engine_of(client), FakeClock(), QueueSettings()
    request = JobRequest(JobKind.GENERATE_MOCK_EXAM, GenerateMockExamInput(), course_id, True)
    enqueue(engine, request, settings, clock)
    unconfirmed = {"spec": SPEC, "confirm": False}
    assert client.put(f"/courses/{course_id}/exam-template", json=unconfirmed).status_code == 200
    lease = claim(engine, "w1", settings, clock)
    assert lease is not None
    ai = happy_ai(lecture_id)

    with pytest.raises(JobError, match=messages.MOCK_EXAM_NEEDS_TEMPLATE) as failed:
        generate_mock_exam(
            Context(engine, lease, lambda: fake(ai), settings, clock, TIMEOUT_SECONDS)
        )

    assert not failed.value.retryable
    assert ai.calls == []


def test_template_deleted_mid_generation_saves_without_it(
    client: TestClient, course_id: int
) -> None:
    """The exam is saved with no template link instead of failing on the foreign key."""
    lecture_id = setup_course(client, course_id)
    engine, clock, settings = engine_of(client), FakeClock(), QueueSettings()
    request = JobRequest(JobKind.GENERATE_MOCK_EXAM, GenerateMockExamInput(), course_id, True)
    enqueue(engine, request, settings, clock)
    lease = claim(engine, "w1", settings, clock)
    assert lease is not None
    ai = happy_ai(lecture_id)
    done = generate_mock_exam(
        Context(engine, lease, lambda: fake(ai), settings, clock, TIMEOUT_SECONDS)
    )
    with Session(engine) as session:
        session.delete(session.exec(select(ExamTemplate)).one())
        session.commit()

    complete(engine, lease, done, clock)

    exam = _exam(client)
    assert exam.template_id is None and len(_questions(client)) == len(drafts(lecture_id))
