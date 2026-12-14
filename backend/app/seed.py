"""Idempotent demo data for a fresh database: the EASS course itself."""

import json
from datetime import datetime
from pathlib import Path

from sqlalchemy import Engine
from sqlmodel import Session, select

from app.importers import build_lecture
from app.models.course import Course, CourseCreate
from app.models.question import QuestionCreate
from app.models.task import Task, TaskCreate, TaskKind
from app.question_build import build_question

SEED_DIR = Path(__file__).parent / "seed_data"

# Real EASS lectures, anonymized with scripts/anonymize_transcript.py.
DEMO_LECTURES = ("eass-lecture-01.transcript.md", "eass-lecture-02.transcript.md")

# Hand-written practice questions; "lecture", when present, is a 1-based index into
# DEMO_LECTURES. The last three are course-level showcase questions that use every stimulus kind
# and answer type, so Practice demonstrates all of them on a fresh database.
DEMO_QUESTIONS = SEED_DIR / "eass-questions.json"
LECTURE_INDEX = "lecture"

DEMO_COURSE = CourseCreate(
    name="Engineering of Advanced Software Solutions",
    code="EASS",
    semester="2027A",
)

DEMO_TASKS = [
    TaskCreate(title="EX1: Backend", kind=TaskKind.HOMEWORK, due_at=datetime(2026, 11, 9, 23, 59)),
    TaskCreate(
        title="EX2: Frontend + backend",
        kind=TaskKind.HOMEWORK,
        due_at=datetime(2026, 11, 30, 23, 59),
    ),
    TaskCreate(
        title="EX3: Complete product", kind=TaskKind.PROJECT, due_at=datetime(2027, 1, 11, 23, 59)
    ),
    TaskCreate(
        title="Open-source evidence: 3 merged PRs",
        kind=TaskKind.OTHER,
        due_at=datetime(2027, 1, 11, 23, 59),
    ),
]


def seed(engine: Engine) -> bool:
    """Insert the demo course, lectures, questions and tasks if the database has no courses.

    Data goes through the Create schemas above, so the seed obeys the same limits
    as API input. Running it twice changes nothing.

    Args:
        engine: Engine to write to.

    Returns:
        True if data was inserted, False if the database already had courses.
    """
    with Session(engine) as session:
        if session.exec(select(Course.id).limit(1)).first() is not None:
            return False
        course = Course.model_validate(DEMO_COURSE)
        session.add(course)
        session.flush()  # assigns course.id for the tasks below
        lectures = [
            build_lecture(course.id, name, (SEED_DIR / name).read_bytes()) for name in DEMO_LECTURES
        ]
        session.add_all(lectures)
        session.flush()  # assigns lecture ids for the questions below
        for item in json.loads(DEMO_QUESTIONS.read_text(encoding="utf-8")):
            index = item.pop(LECTURE_INDEX, None)
            lecture_id = None if index is None else lectures[index - 1].id
            body = QuestionCreate.model_validate({**item, "lecture_id": lecture_id})
            session.add(build_question(session, course.id, body))
        for task in DEMO_TASKS:
            session.add(Task.model_validate(task, update={"course_id": course.id}))
        session.commit()
        return True
