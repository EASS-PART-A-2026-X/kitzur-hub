"""Run the real lecture analysis job on one transcript against the capture service.

Run by ``scripts/demo_content/record.sh`` with the backend environment, on a throwaway database.
"""

import sys
from collections.abc import Callable
from pathlib import Path
from tempfile import TemporaryDirectory

from app.ai_client import AIClient
from app.db import make_engine
from app.importers import build_lecture
from app.job_payloads import AnalyzeLectureInput, GeneratePracticeInput
from app.migrate import upgrade_database
from app.models.common import saved_id
from app.models.course import Course, CourseCreate
from app.models.job import JobKind
from app.models.question import Question
from app.pipelines.catalog import PIPELINES
from app.pipelines.registry import Context
from app.queue.enqueue import JobRequest, claim, enqueue
from app.queue.settings import QueueSettings, utcnow
from kitzur_contracts.limits import PRACTICE_GENERATE_MAX
from kitzur_contracts.questions import AnswerType
from pydantic import BaseModel
from sqlalchemy import Engine
from sqlmodel import Session, select

OVERVIEW_FOLDER = "SummaryOverviewRequest"
QUEUE = QueueSettings(workers=1, queue_max=1, recover_on_startup=False)


def run_job(engine: Engine, kind: JobKind, body: BaseModel, course_id: int, ai_url: str) -> None:
    """Run one job to its saved result, like a worker would."""
    enqueue(engine, JobRequest(kind, body, course_id), QUEUE, utcnow)
    lease = claim(engine, "demo-content", QUEUE, utcnow)
    if lease is None:
        raise RuntimeError("no job was claimed")
    pipeline = PIPELINES[kind]
    ctx = Context(engine, lease, lambda: AIClient(ai_url), QUEUE, utcnow, pipeline.timeout_seconds)
    result = pipeline.run(ctx)
    with Session(engine) as session:
        if result.on_commit is not None:
            result.on_commit(session)
        session.commit()


def run_lecture(
    transcript: Path, course: CourseCreate, ai_url: str, analyzed: Callable[[], bool]
) -> None:
    """Import one transcript into a new database, analyze it, then ask for practice cards.

    Developer note: the cards request is built from the saved sections, so cards are asked for
    only once every analysis answer is recorded.
    """
    with TemporaryDirectory() as folder:
        engine = make_engine(f"sqlite:///{folder}/demo.db")
        upgrade_database(engine)
        with Session(engine) as session:
            row = Course.model_validate(course)
            session.add(row)
            session.flush()
            course_id = saved_id(row.id, "course")
            lecture = build_lecture(course_id, transcript.name, transcript.read_bytes())
            session.add(lecture)
            session.commit()
            lecture_id = saved_id(lecture.id, "lecture")
        body = AnalyzeLectureInput(lecture_id=lecture_id)
        run_job(engine, JobKind.ANALYZE_LECTURE, body, course_id, ai_url)
        if analyzed():
            practice = GeneratePracticeInput(
                lecture_id=lecture_id,
                count=PRACTICE_GENERATE_MAX,
                answer_types=[AnswerType.CHOICE],
            )
            run_job(engine, JobKind.GENERATE_PRACTICE, practice, course_id, ai_url)
            with Session(engine) as session:
                print(f"practice cards accepted: {len(session.exec(select(Question.id)).all())}")
        engine.dispose()


def report(pending: Path) -> int:
    """Print the requests still waiting for an answer.

    Developer note: an overview is written from the sections, so while a section is missing its
    request holds demo text and must not be answered.
    """
    waiting = sorted(pending.rglob("*.md"))
    first = [path for path in waiting if path.parent.name != OVERVIEW_FOLDER]
    if first:
        for path in set(waiting) - set(first):
            path.unlink()
    for path in first or waiting:
        print(f"PENDING {path}")
    print("DONE" if not waiting else f"{len(first or waiting)} pending")
    return len(waiting)


if __name__ == "__main__":
    transcript, name, code, semester, ai_url, pending_dir = sys.argv[1:]
    pending = Path(pending_dir)
    course = CourseCreate(name=name, code=code, semester=semester)
    run_lecture(Path(transcript), course, ai_url, lambda: not any(pending.rglob("*.md")))
    report(pending)
