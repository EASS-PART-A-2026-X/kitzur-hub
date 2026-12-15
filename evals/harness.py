"""A throwaway course database per case, and the real backend pipeline run against it.

Every case gets a fresh SQLite file migrated to the newest schema, so recorded call order never
depends on which cases ran before (for example lecture chunks embedded by an earlier question).
"""

from collections.abc import Callable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path
from tempfile import TemporaryDirectory

from app.ai_client import AIClient
from app.db import make_engine
from app.importers import build_lecture
from app.materials import extract_plain, text_sha256
from app.migrate import upgrade_database
from app.models.common import saved_id
from app.models.course import Course
from app.models.exam_template import ExamTemplate
from app.models.job import JobKind
from app.models.lecture import Lecture
from app.models.material import Material, MaterialKind
from app.pipelines.catalog import PIPELINES
from app.pipelines.registry import Context, JobError, PipelineResult
from app.queue.enqueue import JobRequest, claim, enqueue
from app.queue.settings import QueueSettings, utcnow
from app.queue.transitions import complete
from app.search.index import index_lecture
from kitzur_contracts.templates import ExamTemplateSpec
from pydantic import BaseModel
from sqlalchemy import Engine
from sqlmodel import Session, select

from evals import ROOT, messages
from evals.transport import CaseKey, CaseTransport, ReplayError
from evals.types import CourseSpec

DB_FILE = "eval.db"
SQLITE_URL = "sqlite:///{path}"
WORKER = "eval-worker"
# One job at a time, and a queue that never refuses the case's single job.
QUEUE = QueueSettings(workers=1, queue_max=1, recover_on_startup=False)
UTF8 = "utf-8"
SegmentTexts = dict[tuple[int, int], str]


class CaseFailed(Exception):
    """The pipeline failed the case's job; the message names the reason."""


@dataclass(frozen=True)
class EvalEnv:
    """How a run reaches the AI service.

    Attributes:
        transport_for: Opens the replaying or recording transport of one case.
        ai_url: AI service root URL (live mode calls it; offline mode never does).
    """

    transport_for: Callable[[CaseKey], CaseTransport]
    ai_url: str


@contextmanager
def case_transport(env: EvalEnv, key: CaseKey) -> Iterator[CaseTransport]:
    """Open a case's transport and finish it when the case ends, completed or not.

    Yields:
        The transport every AI client of the case sends through.
    """
    transport = env.transport_for(key)
    completed = False
    try:
        yield transport
        completed = True
    finally:
        transport.finish(completed=completed)


def past_exam_texts(course: CourseSpec) -> list[str]:
    """Return the text of every past exam the course lists, as the backend extracts it."""
    return [extract_plain((ROOT / ref.path).read_bytes()).text for ref in course.past_exams]


@dataclass(frozen=True)
class CourseDb:
    """A case's database and the ids the scorers need.

    Attributes:
        engine: Engine of the case's SQLite file.
        course_id: The course every row belongs to.
        lecture_files: Lecture file name by lecture id.
        past_exam_texts: The text of every past exam loaded, newest first as listed.
    """

    engine: Engine
    course_id: int
    lecture_files: dict[int, str]
    past_exam_texts: list[str]

    def segment_texts(self) -> SegmentTexts:
        """Return every segment's text by ``(lecture_id, segment_index)``."""
        with Session(self.engine) as session:
            return {
                (saved_id(lecture.id, "lecture"), index): segment.text
                for lecture in session.exec(select(Lecture))
                for index, segment in enumerate(lecture.segments)
            }


def _past_exam(course_id: int, course: CourseSpec, name: str, case_id: str) -> Material:
    """Build the past exam row for a file the course lists.

    Raises:
        CaseFailed: The course does not list a past exam with that file name.
    """
    for ref in course.past_exams:
        path = ROOT / ref.path
        if path.name == name:
            text = extract_plain(path.read_bytes()).text
            return Material(
                course_id=course_id,
                kind=MaterialKind.PAST_EXAM,
                filename=name,
                exam_year=ref.year,
                exam_term=ref.term,
                text=text,
                sha256=text_sha256(text),
                created_at=utcnow(),
            )
    raise CaseFailed(
        messages.UNKNOWN_PAST_EXAM.format(case_id=case_id, name=name, slug=course.slug)
    )


def _populate(
    engine: Engine, course: CourseSpec, case_id: str, exams: list[str], template: str | None
) -> CourseDb:
    """Insert the course, its indexed lectures, the case's past exams and confirmed template."""
    with Session(engine) as session:
        row = Course(name=course.name, code=course.code, semester=course.semester)
        session.add(row)
        session.flush()
        course_id = saved_id(row.id, "course")
        files: dict[int, str] = {}
        for relative in course.lectures:
            path = ROOT / relative
            lecture = build_lecture(course_id, path.name, path.read_bytes())
            session.add(lecture)
            session.flush()
            index_lecture(session, lecture)
            files[saved_id(lecture.id, "lecture")] = path.name
        materials = [_past_exam(course_id, course, name, case_id) for name in exams]
        session.add_all(materials)
        session.flush()
        if template is not None:
            spec = ExamTemplateSpec.model_validate_json((ROOT / template).read_text(UTF8))
            now = utcnow()
            session.add(
                ExamTemplate(
                    course_id=course_id,
                    spec=spec,
                    source_material_ids=[saved_id(m.id, "material") for m in materials],
                    confirmed=True,
                    confirmed_at=now,
                    updated_at=now,
                )
            )
        session.commit()
        return CourseDb(engine, course_id, files, [m.text for m in materials])


@contextmanager
def course_db(
    course: CourseSpec, case_id: str, exams: list[str], template: str | None = None
) -> Iterator[CourseDb]:
    """Yield a fresh, migrated database holding one course; deleted afterwards.

    Args:
        course: The course's sources.
        case_id: The case, for error messages.
        exams: File names of the past exams to load, in the order given.
        template: Path of a template to store as confirmed, if the case needs one.

    Yields:
        The populated database.
    """
    with TemporaryDirectory() as tmp:
        engine = make_engine(SQLITE_URL.format(path=Path(tmp) / DB_FILE))
        try:
            upgrade_database(engine)
            yield _populate(engine, course, case_id, exams, template)
        finally:
            engine.dispose()


def run_job(
    db: CourseDb, kind: JobKind, body: BaseModel, transport: CaseTransport, ai_url: str
) -> PipelineResult:
    """Queue one job, claim it and run its registered pipeline, as a worker would.

    Args:
        db: The case's database.
        kind: The job kind; its pipeline comes from the backend's registry.
        body: The job input.
        transport: Carries every AI service call (replayed or recorded).
        ai_url: AI service root URL.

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
        return AIClient(base_url=ai_url, transport=transport)

    ctx = Context(db.engine, lease, make_ai, QUEUE, utcnow, pipeline.timeout_seconds)
    try:
        done = pipeline.run(ctx)
    except JobError as exc:
        raise CaseFailed(messages.JOB_FAILED.format(reason=exc.reason, error=exc.error)) from exc
    complete(db.engine, lease, done, utcnow)
    return done


def attempt[T](call: Callable[[], T]) -> tuple[T | None, str | None]:
    """Run one case, turning an expected failure into an error text.

    Bugs in the evals themselves are not caught: they should stop the run.

    Returns:
        The value and no error, or no value and the error text.
    """
    try:
        return call(), None
    except (CaseFailed, ReplayError) as exc:
        return None, str(exc)
