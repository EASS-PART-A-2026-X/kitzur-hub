"""A throwaway database per case, copied from a seeded course template, and the real pipeline.

Each course is seeded and migrated once per run into a template file. Suites that search (ask,
mock exam) also embed the template's lecture chunks once, through the course's own embeddings
recording, instead of once per case. Every case then runs on its own copy of the template, so
cases stay isolated and the recorded call order never depends on which cases ran before.
"""

import shutil
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path
from tempfile import TemporaryDirectory

from app.ai_client import AIClient
from app.db import make_engine
from app.migrate import upgrade_database
from app.models.common import saved_id
from app.models.job import JobKind
from app.models.lecture import Lecture
from app.pipelines.catalog import PIPELINES
from app.pipelines.registry import Context, JobError, PipelineResult
from app.queue.enqueue import JobRequest, claim, enqueue
from app.queue.settings import QueueSettings, utcnow
from app.queue.transitions import complete
from app.search.embeddings import embed_missing_chunks
from app.search.excerpt import format_time
from pydantic import BaseModel
from sqlalchemy import Engine
from sqlmodel import Session, select

from evals import messages
from evals.recording_files import RecordingError, RecordingKey, embeddings_key
from evals.seeding import CaseFailed, SeededCourse, seed_case, seed_course
from evals.transport import CaseTransport
from evals.types import CourseSpec, ReplayedRecording, Segments, StoredSegment

DB_FILE = "eval.db"
SQLITE_URL = "sqlite:///{path}"
# Folds the write-ahead log into the database file, so copying the one file copies everything.
CHECKPOINT = "PRAGMA wal_checkpoint(TRUNCATE)"
WORKER = "eval-worker"
# One job at a time, and a queue that never refuses the case's single job.
QUEUE = QueueSettings(workers=1, queue_max=1, recover_on_startup=False)
TEMPLATE_FILE = "{slug}-{kind}.db"
EMBEDDED = "embedded"
PLAIN = "plain"


@dataclass(frozen=True)
class CourseTemplate:
    """A seeded course database file that cases copy."""

    path: Path
    seeded: SeededCourse


class EvalEnv:
    """How a run reaches the AI service, and the course templates it built so far."""

    def __init__(
        self, transport_for: Callable[[RecordingKey], CaseTransport], ai_url: str, workdir: Path
    ) -> None:
        """Set up a run.

        Args:
            transport_for: Opens the replaying or recording transport of one recording.
            ai_url: AI service root URL (live mode calls it; offline mode never does).
            workdir: Where course templates are kept for the run.
        """
        self.transport_for = transport_for
        self.ai_url = ai_url
        self.replayed: list[ReplayedRecording] = []
        self._workdir = workdir
        self._templates: dict[tuple[str, bool], CourseTemplate] = {}
        self._failures: dict[tuple[str, bool], RecordingError] = {}

    def client(self, transport: CaseTransport) -> AIClient:
        """Open an AI client that sends every call through ``transport``."""
        return AIClient(base_url=self.ai_url, transport=transport)

    def course_template(self, course: CourseSpec, embedded: bool) -> CourseTemplate:
        """Return the course's template database, building it on first use.

        Args:
            course: The course.
            embedded: Embed the lecture chunks (once per run, through the course recording).

        Raises:
            RecordingError: The embeddings recording is missing, stale or could not be saved;
                raised again for every later case of the course, without another attempt.
        """
        key = (course.slug, embedded)
        if key in self._failures:
            raise self._failures[key]
        if key not in self._templates:
            try:
                self._templates[key] = self._build(course, embedded)
            except RecordingError as exc:
                self._failures[key] = exc
                raise
        return self._templates[key]

    def _build(self, course: CourseSpec, embedded: bool) -> CourseTemplate:
        """Migrate and seed a new template file, embedding its chunks when asked."""
        kind = EMBEDDED if embedded else PLAIN
        path = self._workdir / TEMPLATE_FILE.format(slug=course.slug, kind=kind)
        engine = make_engine(SQLITE_URL.format(path=path))
        try:
            upgrade_database(engine)
            seeded = seed_course(engine, course)
            if embedded:
                self._embed(engine, course, seeded)
            with engine.connect() as connection:
                connection.exec_driver_sql(CHECKPOINT)
        finally:
            engine.dispose()
        return CourseTemplate(path, seeded)

    def _embed(self, engine: Engine, course: CourseSpec, seeded: SeededCourse) -> None:
        """Embed every chunk of the course through its embeddings recording."""
        with case_transport(self, embeddings_key(course.slug)) as transport:
            ai = self.client(transport)
            try:
                with Session(engine) as session:
                    embed_missing_chunks(session, ai, seeded.course_id)
            finally:
                ai.close()


@contextmanager
def open_env(
    transport_for: Callable[[RecordingKey], CaseTransport], ai_url: str
) -> Iterator[EvalEnv]:
    """Yield a run's environment; its course templates are deleted afterwards."""
    with TemporaryDirectory() as workdir:
        yield EvalEnv(transport_for, ai_url, Path(workdir))


@contextmanager
def case_transport(env: EvalEnv, key: RecordingKey) -> Iterator[CaseTransport]:
    """Open a recording's transport and finish it when its calls end, completed or not.

    Yields:
        The transport every AI client of the case sends through.
    """
    transport = env.transport_for(key)
    completed = False
    try:
        yield transport
        completed = True
    finally:
        if transport.replayed_calls:
            env.replayed.append(
                ReplayedRecording(str(key), transport.replayed_calls, transport.drifted_calls)
            )
        transport.finish(completed=completed)


@dataclass(frozen=True)
class CourseDb:
    """A case's database and the ids the scorers need.

    Attributes:
        engine: Engine of the case's SQLite file.
        course_id: The course every row belongs to.
        lecture_files: Lecture file name by lecture id.
    """

    engine: Engine
    course_id: int
    lecture_files: dict[int, str]

    def segments(self) -> Segments:
        """Return every stored segment by ``(lecture_id, segment_index)``."""
        with Session(self.engine) as session:
            return {
                (saved_id(lecture.id, "lecture"), index): StoredSegment(
                    format_time(segment.start_sec), segment.speaker, segment.text
                )
                for lecture in session.exec(select(Lecture))
                for index, segment in enumerate(lecture.segments)
            }


@dataclass(frozen=True)
class CaseSetup:
    """What a case needs in its database besides the course and lectures.

    Attributes:
        case_id: The case, for error messages.
        exams: File names of the past exams to load, in the order given.
        template: Path of a template to store as confirmed, if the case needs one.
        embedded: Start from the course template with embedded chunks (suites that search).
    """

    case_id: str
    exams: list[str]
    template: str | None = None
    embedded: bool = True


@contextmanager
def course_db(env: EvalEnv, course: CourseSpec, setup: CaseSetup) -> Iterator[CourseDb]:
    """Yield a private copy of the course template with the case's rows; deleted afterwards.

    Raises:
        RecordingError: The course's embeddings recording is missing or stale.
        CaseFailed: The case names a past exam the course does not list.
    """
    template = env.course_template(course, setup.embedded)
    with TemporaryDirectory() as tmp:
        path = Path(tmp) / DB_FILE
        shutil.copy2(template.path, path)
        engine = make_engine(SQLITE_URL.format(path=path))
        try:
            seed_case(engine, course, setup.case_id, setup.exams, setup.template)
            seeded = template.seeded
            yield CourseDb(engine, seeded.course_id, seeded.lecture_files)
        finally:
            engine.dispose()


def run_job(
    env: EvalEnv, db: CourseDb, kind: JobKind, body: BaseModel, transport: CaseTransport
) -> PipelineResult:
    """Queue one job, claim it and run its registered pipeline, as a worker would.

    Args:
        env: The run's environment (AI service URL).
        db: The case's database.
        kind: The job kind; its pipeline comes from the backend's registry.
        body: The job input.
        transport: Carries every AI service call (replayed or recorded).

    Returns:
        The completed pipeline result (its ``on_commit`` writes are already saved).

    Raises:
        CaseFailed: The pipeline failed the job.
    """
    enqueue(db.engine, JobRequest(kind, body, db.course_id), QUEUE, utcnow)
    lease = claim(db.engine, WORKER, QUEUE, utcnow)
    if lease is None:
        raise CaseFailed(messages.NO_JOB_CLAIMED)
    pipeline = PIPELINES[kind]

    def make_ai() -> AIClient:
        """Open a client that sends every call through the case's transport."""
        return env.client(transport)

    ctx = Context(db.engine, lease, make_ai, QUEUE, utcnow, pipeline.timeout_seconds)
    try:
        done = pipeline.run(ctx)
    except JobError as exc:
        raise CaseFailed(messages.JOB_FAILED.format(reason=exc.reason, error=exc.error)) from exc
    complete(db.engine, lease, done, utcnow)
    return done


def attempt[T](call: Callable[[], T]) -> tuple[T | None, str | None]:
    """Run one step of a case, turning an expected failure into an error text.

    Bugs in the evals themselves are not caught: they should stop the run.

    Returns:
        The value and no error, or no value and the error text.
    """
    try:
        return call(), None
    except (CaseFailed, RecordingError) as exc:
        return None, str(exc)
