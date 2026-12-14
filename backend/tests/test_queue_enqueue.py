"""Enqueueing jobs: queue positions and the queue size limit."""

import threading

import pytest
from sqlalchemy import Engine
from sqlmodel import Session, select

from app.job_payloads import GeneralAnswerInput
from app.models.course import Course
from app.models.job import Job, JobKind, JobStatus
from app.queue.enqueue import JobRequest, claim, enqueue
from app.queue.errors import QueueFull
from app.queue.settings import FINISHED, QueueSettings
from tests.conftest import FakeClock
from tests.queue_helpers import job_events


def test_enqueue_records_position(engine: Engine) -> None:
    """Each queued job gets its queue depth position and optional course_id."""
    clock = FakeClock()
    settings = QueueSettings()

    with Session(engine) as session:
        course = Course(name="Algorithms", code="ALG-1", semester="2027A")
        session.add(course)
        session.commit()
        session.refresh(course)
        assert course.id is not None
        course_id = course.id

    j1 = enqueue(
        engine,
        JobRequest(JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="1")),
        settings,
        clock,
    )
    j2 = enqueue(
        engine,
        JobRequest(JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="2")),
        settings,
        clock,
    )
    j3 = enqueue(
        engine,
        JobRequest(JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="3"), course_id=course_id),
        settings,
        clock,
    )

    assert FINISHED == (JobStatus.DONE, JobStatus.FAILED)
    assert j1.id is not None and j2.id is not None and j3.id is not None
    assert j3.course_id == course_id
    assert j3.status == JobStatus.QUEUED
    assert j3.attempt == 0
    assert j3.created_at == clock()
    assert j3.available_at == clock()
    assert job_events(engine, j1.id) == [(1, "queued", {"position": 1})]
    assert job_events(engine, j2.id) == [(1, "queued", {"position": 2})]
    assert job_events(engine, j3.id) == [(1, "queued", {"position": 3})]


def test_queue_full_raises(engine: Engine) -> None:
    """Enqueuing past queue_max raises QueueFull without inserting a row."""
    clock = FakeClock()
    settings = QueueSettings(queue_max=2)

    enqueue(
        engine,
        JobRequest(JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="1")),
        settings,
        clock,
    )
    enqueue(
        engine,
        JobRequest(JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="2")),
        settings,
        clock,
    )

    with pytest.raises(QueueFull):
        enqueue(
            engine,
            JobRequest(JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="3")),
            settings,
            clock,
        )

    with Session(engine) as session:
        assert len(session.exec(select(Job)).all()) == 2

    # Claiming one frees a queued slot because queue_max bounds QUEUED depth.
    assert claim(engine, "w1", settings, clock) is not None
    j4 = enqueue(
        engine,
        JobRequest(JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="4")),
        settings,
        clock,
    )
    assert j4.id is not None
    assert job_events(engine, j4.id) == [(1, "queued", {"position": 2})]


def test_concurrent_enqueue_respects_queue_max(engine: Engine) -> None:
    """Six racing threads cannot exceed queue_max=3 on a file SQLite DB."""
    clock = FakeClock()
    settings = QueueSettings(queue_max=3)
    barrier = threading.Barrier(6)
    succeeded: list[int] = []
    full_count = 0
    errors: list[Exception] = []
    lock = threading.Lock()

    def worker(idx: int) -> None:
        nonlocal full_count
        barrier.wait()
        try:
            job = enqueue(
                engine,
                JobRequest(JobKind.GENERAL_ANSWER, GeneralAnswerInput(question=str(idx))),
                settings,
                clock,
            )
            assert job.id is not None
            with lock:
                succeeded.append(job.id)
        except QueueFull:
            with lock:
                full_count += 1
        except Exception as exc:
            with lock:
                errors.append(exc)

    threads = [threading.Thread(target=worker, args=(i,)) for i in range(6)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()

    assert errors == []
    assert len(succeeded) == 3
    assert full_count == 3
    positions = sorted(job_events(engine, jid)[0][2]["position"] for jid in succeeded)
    assert positions == [1, 2, 3]
