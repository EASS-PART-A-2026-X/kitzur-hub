"""Idempotent demo data for a fresh database: the EASS course and the Algorithms 1 demo."""

import json
from datetime import date, datetime
from pathlib import Path

from kitzur_contracts.enums import ExamTerm
from kitzur_contracts.templates import ExamTemplateSpec
from sqlalchemy import Engine
from sqlmodel import Session, select

from app.importers import build_lecture
from app.materials import extract_plain, text_sha256
from app.models.common import saved_id
from app.models.course import Course, CourseCreate
from app.models.exam_template import ExamTemplate
from app.models.material import Material, MaterialKind
from app.models.question import QuestionCreate
from app.models.task import Task, TaskCreate, TaskKind
from app.question_build import build_question
from app.queue.settings import utcnow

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


# A fully synthetic Algorithms 1 course: lectures, one past exam and its confirmed template, so
# the exam template and mock exam flows work on a fresh database. No real exam text is used.
ALG_DIR = SEED_DIR / "algorithms1"
ALG_COURSE = CourseCreate(
    name="אלגוריתמים 1 (דמו)",
    code="ALG-101",
    semester="2026B",
    exam_date=date(2027, 2, 15),
)
ALG_LECTURES = (
    "alg-lecture-01.transcript.md",
    "alg-lecture-02.transcript.md",
    "alg-lecture-03.transcript.md",
)
ALG_EXAM = "alg-2026-sem-b-moed-a.txt"
ALG_EXAM_YEAR = 2026
ALG_EXAM_TERM = ExamTerm.SEM_B_MOED_A
ALG_TEMPLATE = ALG_DIR / "alg-template.json"


def _seed_eass(session: Session) -> None:
    """Add the EASS course with its lectures, practice questions and tasks.

    Args:
        session: Open session; the caller commits.
    """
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


def _seed_algorithms(session: Session) -> None:
    """Add the synthetic Algorithms 1 course, its past exam and its confirmed exam template.

    Args:
        session: Open session; the caller commits.
    """
    course = Course.model_validate(ALG_COURSE)
    session.add(course)
    session.flush()  # assigns course.id for the rows below
    course_id = saved_id(course.id, "course")
    session.add_all(
        build_lecture(course_id, name, (ALG_DIR / name).read_bytes()) for name in ALG_LECTURES
    )
    now = utcnow()
    text = extract_plain((ALG_DIR / ALG_EXAM).read_bytes()).text
    exam = Material(
        course_id=course_id,
        kind=MaterialKind.PAST_EXAM,
        filename=ALG_EXAM,
        exam_year=ALG_EXAM_YEAR,
        exam_term=ALG_EXAM_TERM,
        text=text,
        sha256=text_sha256(text),
        created_at=now,
    )
    session.add(exam)
    session.flush()  # assigns exam.id for the template's source list
    session.add(
        ExamTemplate(
            course_id=course_id,
            spec=ExamTemplateSpec.model_validate_json(ALG_TEMPLATE.read_text(encoding="utf-8")),
            source_material_ids=[saved_id(exam.id, "material")],
            confirmed=True,
            confirmed_at=now,
            updated_at=now,
        )
    )


def seed(engine: Engine) -> bool:
    """Insert the demo courses if the database has no courses.

    Courses go through the Create schemas above, so the seed obeys the same limits as API
    input. EASS is inserted first, so it stays the first course a fresh browser opens.
    Running it twice changes nothing. Lectures are indexed for search at startup.

    Args:
        engine: Engine to write to.

    Returns:
        True if data was inserted, False if the database already had courses.
    """
    with Session(engine) as session:
        if session.exec(select(Course.id).limit(1)).first() is not None:
            return False
        _seed_eass(session)
        _seed_algorithms(session)
        session.commit()
        return True
