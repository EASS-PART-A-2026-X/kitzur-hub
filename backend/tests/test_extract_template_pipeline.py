"""Stage 3.7: the extract-template pipeline, from past exams to a saved, unconfirmed template."""

import json
from collections.abc import Callable

import httpx
import pytest
from kitzur_contracts.enums import ExamTerm
from kitzur_contracts.limits import TEMPLATE_EXAM_TEXT_MAX
from kitzur_contracts.templates import ExamTemplateSpec
from sqlalchemy import Engine
from sqlmodel import Session, select

from app import messages
from app.ai_client import AIClient
from app.job_payloads import ExtractTemplateInput
from app.models.course import Course
from app.models.exam_template import ExamTemplate
from app.models.job import Job, JobKind, JobStatus
from app.models.material import Material, MaterialKind
from app.pipelines.extract_template import (
    EXAM_WEIGHTS,
    OLDER_EXAM_MAX_CHARS,
    extract_template,
)
from app.pipelines.registry import Context, JobError
from app.queue.enqueue import JobRequest, claim, enqueue
from app.queue.errors import LeaseLost
from app.queue.lease import Lease
from app.queue.recovery import sweep_expired
from app.queue.settings import QueueSettings
from app.queue.transitions import complete
from app.worker import WorkerPool
from tests.conftest import FakeClock
from tests.fake_ai import fake, streaming
from tests.queue_helpers import job_events
from tests.template_helpers import (
    GOOD_TEMPLATE,
    PROVIDER_FAILED,
    SPEC,
    SPEC_PARTS,
    SPEC_QUESTIONS,
    SPEC_TOTAL,
    VALIDATION_FAILED,
)

LEASE_SECONDS = 60
TIMEOUT_SECONDS = 120
COURSE_NAME = "אלגוריתמים 1"
# Longer than both caps, so the test sees where each exam is cut.
LONG_TEXT_CHARS = TEMPLATE_EXAM_TEXT_MAX + 1000


def _course(engine: Engine) -> int:
    """Insert a course and return its id."""
    with Session(engine) as session:
        course = Course(name=COURSE_NAME, code="ALG", semester="2026B")
        session.add(course)
        session.commit()
        assert course.id is not None
        return course.id


def _exam(
    engine: Engine,
    course_id: int,
    letter: str,
    year: int | None = None,
    term: ExamTerm | None = None,
) -> int:
    """Insert a past exam whose text repeats ``letter`` past both caps; return its id."""
    with Session(engine) as session:
        exam = Material(
            course_id=course_id,
            kind=MaterialKind.PAST_EXAM,
            filename=f"{letter}.txt",
            exam_year=year,
            exam_term=term,
            text=letter * LONG_TEXT_CHARS,
            sha256=letter * 64,
            created_at=FakeClock()(),
        )
        session.add(exam)
        session.commit()
        assert exam.id is not None
        return exam.id


def _claim(engine: Engine, clock: FakeClock, settings: QueueSettings, course_id: int) -> Lease:
    """Queue one extract-template job for the course and claim it."""
    request = JobRequest(JobKind.EXTRACT_TEMPLATE, ExtractTemplateInput(), course_id, True)
    enqueue(engine, request, settings, clock)
    lease = claim(engine, "w1", settings, clock)
    assert lease is not None
    return lease


def _ctx(
    engine: Engine, lease: Lease, clock: FakeClock, settings: QueueSettings, make_ai: Callable
) -> Context:
    """Build a pipeline context around a claimed lease."""
    return Context(engine, lease, make_ai, settings, clock, TIMEOUT_SECONDS)


def _template(engine: Engine, course_id: int) -> ExamTemplate | None:
    """Return the course's saved template, if any."""
    with Session(engine) as session:
        return session.exec(select(ExamTemplate).where(ExamTemplate.course_id == course_id)).first()


def test_full_run_saves_an_unconfirmed_template(engine: Engine) -> None:
    """The job records every step, saves the template newest first and names it in its result."""
    clock, settings = FakeClock(), QueueSettings(lease_seconds=LEASE_SECONDS)
    course_id = _course(engine)
    older = _exam(engine, course_id, "a", 2025)
    newest = _exam(engine, course_id, "b", 2026, ExamTerm.SEM_A_MOED_A)
    lease = _claim(engine, clock, settings, course_id)

    done = extract_template(_ctx(engine, lease, clock, settings, lambda: streaming(GOOD_TEMPLATE)))
    complete(engine, lease, done, clock)

    events = job_events(engine, lease.job_id)
    assert [kind for _, kind, _ in events] == [
        "queued",
        "attempt_started",
        "materials_loaded",
        "ai_request_sent",
        "chars_received",
        "template_saved",
    ]
    assert events[2][2] == {"exams": 2, "newest_material_id": newest}
    assert events[3][2] == {"model": "test", "mode": "template"}
    assert events[-1][2] == {
        "questions": SPEC_QUESTIONS,
        "parts": SPEC_PARTS,
        "total_points": SPEC_TOTAL,
    }
    saved = _template(engine, course_id)
    assert saved is not None
    assert saved.spec == ExamTemplateSpec.model_validate(SPEC)
    assert saved.source_material_ids == [newest, older]
    assert (saved.confirmed, saved.confirmed_at, saved.updated_at) == (False, None, clock())
    with Session(engine) as session:
        job = session.get(Job, lease.job_id)
        assert job is not None
        assert (job.status, job.result) == (JobStatus.DONE, {"template_id": saved.id})


def test_exams_go_newest_first_with_weights_and_caps(engine: Engine) -> None:
    """Three newest exams are sent by year and term, weighted 1.0, 0.5, 0.25, and cut to size."""
    clock, settings = FakeClock(), QueueSettings(lease_seconds=LEASE_SECONDS)
    course_id = _course(engine)
    _exam(engine, course_id, "u")
    oldest = _exam(engine, course_id, "a", 2025, ExamTerm.SUMMER_MOED_B)
    newest = _exam(engine, course_id, "c", 2026, ExamTerm.SEM_B_MOED_A)
    middle = _exam(engine, course_id, "b", 2026, ExamTerm.SEM_A_MOED_A)
    sent: list[dict] = []

    def handler(request: httpx.Request) -> httpx.Response:
        """Record the request body and stream a good template."""
        sent.append(json.loads(request.content))
        return httpx.Response(200, content=GOOD_TEMPLATE)

    lease = _claim(engine, clock, settings, course_id)
    extract_template(_ctx(engine, lease, clock, settings, lambda: fake(handler)))

    exams = sent[0]["exams"]
    assert sent[0]["course_name"] == COURSE_NAME
    assert [e["material_id"] for e in exams] == [newest, middle, oldest]
    assert tuple(e["weight"] for e in exams) == EXAM_WEIGHTS
    assert [len(e["text"]) for e in exams] == [
        TEMPLATE_EXAM_TEXT_MAX,
        OLDER_EXAM_MAX_CHARS,
        OLDER_EXAM_MAX_CHARS,
    ]
    assert (exams[0]["exam_year"], exams[0]["exam_term"]) == (2026, "sem_b_moed_a")


def test_re_extract_overwrites_a_confirmed_template(engine: Engine) -> None:
    """A new extraction replaces the confirmed template in place and resets it to unconfirmed."""
    clock, settings = FakeClock(), QueueSettings(lease_seconds=LEASE_SECONDS)
    course_id = _course(engine)
    exam_id = _exam(engine, course_id, "a", 2026)
    spec = ExamTemplateSpec.model_validate(SPEC)
    with Session(engine) as session:
        old = ExamTemplate(
            course_id=course_id,
            spec=spec.model_copy(update={"duration_minutes": 180}),
            source_material_ids=[],
            confirmed=True,
            confirmed_at=clock(),
            updated_at=clock(),
        )
        session.add(old)
        session.commit()
        old_id = old.id
    clock.advance(LEASE_SECONDS)
    lease = _claim(engine, clock, settings, course_id)

    done = extract_template(_ctx(engine, lease, clock, settings, lambda: streaming(GOOD_TEMPLATE)))
    complete(engine, lease, done, clock)

    saved = _template(engine, course_id)
    assert saved is not None
    assert saved.id == old_id
    assert saved.spec == spec
    assert (saved.confirmed, saved.confirmed_at) == (False, None)
    assert (saved.source_material_ids, saved.updated_at) == ([exam_id], clock())


def test_lost_lease_saves_no_template(engine: Engine) -> None:
    """A worker whose lease expired before completing never writes the template."""
    clock, settings = FakeClock(), QueueSettings(lease_seconds=LEASE_SECONDS)
    course_id = _course(engine)
    _exam(engine, course_id, "a", 2026)
    stale = _claim(engine, clock, settings, course_id)
    done = extract_template(_ctx(engine, stale, clock, settings, lambda: streaming(GOOD_TEMPLATE)))
    clock.advance(LEASE_SECONDS + 1)
    assert sweep_expired(engine, settings, clock, lambda _: True) == 1

    with pytest.raises(LeaseLost):
        complete(engine, stale, done, clock)

    assert _template(engine, course_id) is None


def test_past_exam_deleted_while_queued_fails_the_job(engine: Engine) -> None:
    """With nothing left to read the job fails for good, before any AI call."""
    clock, settings = FakeClock(), QueueSettings(lease_seconds=LEASE_SECONDS)
    course_id = _course(engine)
    exam_id = _exam(engine, course_id, "a", 2026)
    lease = _claim(engine, clock, settings, course_id)
    with Session(engine) as session:
        session.delete(session.get_one(Material, exam_id))
        session.commit()

    def make_ai() -> AIClient:
        """Fail the test: no AI call is expected."""
        pytest.fail("the AI service was called")

    with pytest.raises(JobError, match=messages.TEMPLATE_NEEDS_PAST_EXAM) as failed:
        extract_template(_ctx(engine, lease, clock, settings, make_ai))

    assert not failed.value.retryable


def _worker_run(engine: Engine, stream: bytes) -> tuple[Job, list[str]]:
    """Run one worker cycle on a fresh extraction job whose AI service streams ``stream``.

    Returns:
        The job row after the cycle and its event types.
    """
    clock, settings = FakeClock(), QueueSettings(lease_seconds=LEASE_SECONDS)
    course_id = _course(engine)
    _exam(engine, course_id, "a", 2026)
    request = JobRequest(JobKind.EXTRACT_TEMPLATE, ExtractTemplateInput(), course_id, True)
    job_id = enqueue(engine, request, settings, clock).id
    assert job_id is not None

    def make_ai() -> AIClient:
        """Open a client on the canned stream."""
        return streaming(stream)

    assert WorkerPool(engine, make_ai, settings, clock=clock).run_once("w1") is True
    with Session(engine) as session:
        job = session.get(Job, job_id)
        assert job is not None
    return job, [kind for _, kind, _ in job_events(engine, job_id)]


def test_validation_failure_fails_without_retry(engine: Engine) -> None:
    """A template the model kept breaking fails the job for good, with nothing saved."""
    job, kinds = _worker_run(engine, VALIDATION_FAILED)

    assert job.status == JobStatus.FAILED
    assert kinds[-1] == "failed"
    assert "retry_scheduled" not in kinds
    assert _template(engine, job.course_id or 0) is None


def test_provider_failure_schedules_a_retry(engine: Engine) -> None:
    """A provider fault puts the job back in the queue for another attempt."""
    job, kinds = _worker_run(engine, PROVIDER_FAILED)

    assert job.status == JobStatus.QUEUED
    assert kinds[-1] == "retry_scheduled"
    assert job.available_at > job.created_at
