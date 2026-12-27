"""The server under class-size load and on SIGTERM, against a real Uvicorn process."""

import asyncio
import signal
import sqlite3
import subprocess
from collections import Counter
from contextlib import AsyncExitStack
from datetime import UTC, datetime, timedelta
from pathlib import Path

import httpx
from sqlmodel import Session

from app.db import make_engine
from app.job_payloads import GeneralAnswerInput
from app.migrate import upgrade_database
from app.models.job import Job, JobEvent, JobKind, JobStatus
from app.queue.enqueue import JobRequest, enqueue
from app.queue.settings import QueueSettings, utcnow
from tests.job_helpers import QUESTION, parse_message
from tests.live_server import connect, live_server, open_stream, upload_signal

# The old pool held 15 connections: 5 kept open and 10 more.
STREAMS = 20
# Well past the old pool plus the 40 worker threads, which is where requests deadlocked, and under
# the 128 connections macOS queues on one socket: past that it refuses them before Uvicorn accepts.
PARALLEL_READS = 120
# These answers take milliseconds; the old code needed 5 s (lock) to 30 s (pool timeout).
FAST_SECONDS = 1.0
# Docker sends SIGKILL this long after SIGTERM.
DOCKER_GRACE_SECONDS = 10.0
SLOW_AI_APP = "tests.slow_ai_app:app"
UPLOAD_SIGNAL_APP = "tests.upload_signal_app:app"
# Far more than an upload needs to reach its write, yet under SQLite's 5 s wait for the lock.
UPLOAD_START_SECONDS = 3.0
POLL_SECONDS = 0.01


async def wait_for_file(path: Path) -> None:
    """Return as soon as another process has created ``path``."""
    async with asyncio.timeout(UPLOAD_START_SECONDS):
        while not path.exists():
            await asyncio.sleep(POLL_SECONDS)


def add_running_job(db_url: str) -> int:
    """Store a running job with one event, leased long enough that no sweep touches it."""
    engine = make_engine(db_url)
    now = datetime.now(UTC)
    with Session(engine) as session:
        job = Job(
            kind=JobKind.GENERAL_ANSWER,
            status=JobStatus.RUNNING,
            input=QUESTION,
            created_at=now,
            started_at=now,
            attempt=1,
            worker="elsewhere",
            lease_until=now + timedelta(hours=1),
        )
        session.add(job)
        session.flush()
        assert job.id is not None
        job_id = job.id
        session.add(JobEvent(job_id=job_id, seq=1, type="queued", data={"position": 1}, at=now))
        session.commit()
    engine.dispose()
    return job_id


def test_open_streams_leave_the_api_responsive(db_url: str) -> None:
    """More open progress streams than the old pool held, and a database read stays fast."""

    async def scenario(socket: Path, job_id: int) -> None:
        """Hold the streams open, then time one read."""
        async with connect(socket) as client, AsyncExitStack() as streams:
            for _ in range(STREAMS):
                stream = await streams.enter_async_context(open_stream(client, job_id))
                assert parse_message(await anext(stream))[0] == 1
            response = await client.get("/courses", timeout=FAST_SECONDS)
            assert response.status_code == 200

    with live_server(db_url) as (_, socket):
        asyncio.run(scenario(socket, add_running_job(db_url)))


def test_parallel_reads_slow_down_instead_of_failing(db_url: str) -> None:
    """Far more simultaneous reads than threads all get an answer."""

    async def scenario(socket: Path) -> Counter[int]:
        """Send the reads at once and count the status codes."""
        async with connect(socket) as client:
            answers = await asyncio.gather(*(client.get("/courses") for _ in range(PARALLEL_READS)))
        return Counter(answer.status_code for answer in answers)

    with live_server(db_url) as (_, socket):
        assert asyncio.run(scenario(socket)) == {200: PARALLEL_READS}


def test_overload_is_a_quick_503(db_url: str) -> None:
    """Past the connection limit a request is refused at once, not queued."""

    async def scenario(socket: Path, job_id: int) -> None:
        """Fill the limit with one stream, then send one request more."""
        async with connect(socket) as client, open_stream(client, job_id) as stream:
            assert parse_message(await anext(stream))[0] == 1
            refused = await client.get("/courses", timeout=FAST_SECONDS)
            assert refused.status_code == 503

    with live_server(db_url, flags=["--limit-concurrency", "2"]) as (_, socket):
        asyncio.run(scenario(socket, add_running_job(db_url)))


def test_upload_waiting_for_the_database_does_not_stop_other_requests(db_url: str) -> None:
    """While an upload waits for the write lock, requests that need no lock still answer."""

    async def scenario(socket: Path) -> None:
        """Hold the lock, start an upload, and time ``/health``."""
        async with connect(socket) as client:
            course = {"name": "EASS", "code": "EASS-X", "semester": "2027A"}
            course_id = (await client.post("/courses", json=course)).json()["id"]
            lock = sqlite3.connect(db_url.removeprefix("sqlite:///"), isolation_level=None)
            lock.execute("BEGIN IMMEDIATE")
            upload = asyncio.create_task(
                client.post(
                    f"/courses/{course_id}/materials",
                    files={"file": ("s.txt", "סילבוס הקורס: גרפים, מיון וחיפוש. " * 20)},
                    data={"kind": "syllabus"},
                )
            )
            try:
                await wait_for_file(upload_signal(db_url))
                health = await client.get("/health", timeout=FAST_SECONDS)
                assert health.status_code == 200
                assert not upload.done()
            finally:
                lock.close()
            assert (await upload).status_code == 201

    with live_server(db_url, UPLOAD_SIGNAL_APP) as (_, socket):
        asyncio.run(scenario(socket))


def test_sigterm_with_a_stream_and_a_job_exits_in_time_and_resumes(db_url: str) -> None:
    """SIGTERM ends the server inside Docker's grace period; the next boot resumes both."""
    engine = make_engine(db_url)
    upgrade_database(engine)
    request = JobRequest(JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="hang"))
    job_id = enqueue(engine, request, QueueSettings(), utcnow).id
    engine.dispose()

    async def follow(
        socket: Path, last_event_id: int, until: str, process: subprocess.Popen[bytes] | None
    ) -> int:
        """Read events until type ``until``; then stop ``process``, if any, with the stream open.

        Returns:
            The first event id received, which the caller compares with what it asked for.
        """
        async with (
            connect(socket) as client,
            open_stream(client, job_id, last_event_id) as stream,
        ):
            first, kind, _, _ = parse_message(await anext(stream))
            while kind != until:
                _, kind, _, _ = parse_message(await anext(stream))
            if process is not None:
                process.send_signal(signal.SIGTERM)
                await asyncio.to_thread(process.wait, DOCKER_GRACE_SECONDS)
        return first

    with live_server(db_url, SLOW_AI_APP) as (process, socket):
        assert asyncio.run(follow(socket, 0, "attempt_started", process)) == 1

    with live_server(db_url, SLOW_AI_APP) as (_, socket):
        with httpx.Client(transport=httpx.HTTPTransport(uds=str(socket))) as client:
            assert client.get("http://app/health/jobs").json()["recovered_on_startup"] == 1
        assert asyncio.run(follow(socket, 2, "attempt_started", None)) == 3
