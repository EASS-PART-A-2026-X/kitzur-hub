"""Idempotent demo data for a fresh database: the EASS course and the Algorithms 1 demo."""

import json
from datetime import date, datetime, time, timedelta
from pathlib import Path

from kitzur_contracts.enums import ExamTerm
from kitzur_contracts.templates import ExamTemplateSpec
from sqlalchemy import Engine
from sqlmodel import Session, select

from app.db import mark_seed_pending, seed_pending
from app.importers import build_lecture
from app.local_time import LOCAL_TZ
from app.materials import extract_plain, text_sha256
from app.models.common import saved_id
from app.models.course import Course, CourseCreate
from app.models.exam_template import ExamTemplate
from app.models.material import Material, MaterialKind
from app.models.question import QuestionCreate
from app.models.task import Task, TaskCreate, TaskKind, TaskStatus
from app.question_build import build_question
from app.queue.settings import utcnow
from app.seed_exam import seed_finished_exam
from app.write_lock import begin_write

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

# Demo deadlines are days from the seed date, not fixed dates: with fixed dates every e2e test
# that needs an upcoming task or exam starts failing on its own once that date passes.
DEMO_DUE_TIME = time(23, 59)
DEMO_TASKS = (
    ("EX1: Backend", TaskKind.HOMEWORK, -42, TaskStatus.DONE),
    ("EX2: Frontend + backend", TaskKind.HOMEWORK, -21, TaskStatus.DONE),
    ("EX3: Complete product", TaskKind.PROJECT, 21, TaskStatus.TODO),
    ("Open-source evidence: 3 merged PRs", TaskKind.OTHER, 21, TaskStatus.TODO),
)
# The Algorithms 1 exam is after every demo deadline, as in a real semester.
ALG_EXAM_IN_DAYS = 56


# The whole Algorithms 1 semester: 12 real lectures, anonymized and edited, with a synthetic past
# exam, its confirmed template and one finished mock exam.
# Nothing is analyzed yet: the offline AI service holds ready answers for these exact transcripts,
# so changing a course name, a title or a transcript also needs scripts/demo_content.
ALG_DIR = SEED_DIR / "algorithms1"
ALG_COURSE = CourseCreate(
    name="אלגוריתמים 1",
    code="ALG-101",
    semester="2027A",
)
ALG_LECTURE_COUNT = 12
ALG_LECTURES = tuple(
    f"alg-lecture-{number:02}.transcript.md" for number in range(1, ALG_LECTURE_COUNT + 1)
)
ALG_EXAM = "alg-2026-sem-b-moed-a.txt"
ALG_EXAM_YEAR = 2026
ALG_EXAM_TERM = ExamTerm.SEM_B_MOED_A
ALG_TEMPLATE = ALG_DIR / "alg-template.json"
ALG_MOCK_EXAM = ALG_DIR / "alg-mock-exam.json"


def demo_tasks(today: date) -> list[TaskCreate]:
    """Build the EASS demo tasks with deadlines counted from a given day.

    Args:
        today: The seed date.

    Returns:
        The tasks, due at the end of their day.
    """
    return [
        TaskCreate(
            title=title,
            kind=kind,
            due_at=datetime.combine(today + timedelta(days=days), DEMO_DUE_TIME),
            status=status,
        )
        for title, kind, days, status in DEMO_TASKS
    ]


def _seed_eass(session: Session) -> None:
    """Add the EASS course with its lectures, practice questions and tasks.

    Args:
        session: Open session; the caller commits.
    """
    course = Course.model_validate(DEMO_COURSE, update={"is_demo": True})
    session.add(course)
    session.flush()  # assigns course.id for the tasks below
    lectures = [
        build_lecture(course.id, name, (SEED_DIR / name).read_bytes()) for name in DEMO_LECTURES
    ]
    for lecture in lectures:
        lecture.is_demo = True
    session.add_all(lectures)
    session.flush()  # assigns lecture ids for the questions below
    for item in json.loads(DEMO_QUESTIONS.read_text(encoding="utf-8")):
        index = item.pop(LECTURE_INDEX, None)
        lecture_id = None if index is None else lectures[index - 1].id
        body = QuestionCreate.model_validate({**item, "lecture_id": lecture_id})
        question = build_question(session, course.id, body)
        question.is_demo = True
        session.add(question)
    for task in demo_tasks(datetime.now(LOCAL_TZ).date()):
        session.add(Task.model_validate(task, update={"course_id": course.id, "is_demo": True}))


def _seed_algorithms(session: Session) -> None:
    """Add the Algorithms 1 course: its lectures, past exam, template and a finished mock exam.

    Args:
        session: Open session; the caller commits.
    """
    exam_date = datetime.now(LOCAL_TZ).date() + timedelta(days=ALG_EXAM_IN_DAYS)
    course = Course.model_validate(ALG_COURSE, update={"exam_date": exam_date, "is_demo": True})
    session.add(course)
    session.flush()  # assigns course.id for the rows below
    course_id = saved_id(course.id, "course")
    lectures = [
        build_lecture(course_id, name, (ALG_DIR / name).read_bytes()) for name in ALG_LECTURES
    ]
    for lecture in lectures:
        lecture.is_demo = True
    session.add_all(lectures)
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
        is_demo=True,
    )
    session.add(exam)
    session.flush()  # assigns exam.id for the template's source list
    template = ExamTemplate(
        course_id=course_id,
        spec=ExamTemplateSpec.model_validate_json(ALG_TEMPLATE.read_text(encoding="utf-8")),
        source_material_ids=[saved_id(exam.id, "material")],
        confirmed=True,
        confirmed_at=now,
        updated_at=now,
        is_demo=True,
    )
    session.add(template)
    session.flush()  # assigns template.id and the lecture ids for the mock exam
    lecture_ids = [saved_id(lecture.id, "lecture") for lecture in lectures]
    seed_finished_exam(session, ALG_MOCK_EXAM, template, lecture_ids, now)


def seed(engine: Engine) -> bool:
    """Insert the demo courses into a database that startup has just created.

    Courses go through the Create schemas above, so the seed obeys the same limits as API
    input. EASS is inserted first, so it stays the first course a fresh browser opens.
    Lectures are indexed for search at startup.

    Developer note: "no courses" alone would bring the demo back after the student deletes it,
    so the seed runs only while the database is marked as new, and clears the mark in the same
    transaction. A crash in between leaves the mark, and the next start seeds.

    Args:
        engine: Engine to write to.

    Returns:
        True if data was inserted, False if the database is not new or already has courses.
    """
    with Session(engine) as session:
        connection = session.connection()
        begin_write(connection)
        if not seed_pending(connection):
            return False
        mark_seed_pending(connection, False)
        is_empty = session.exec(select(Course.id).limit(1)).first() is None
        if is_empty:
            _seed_eass(session)
            _seed_algorithms(session)
        session.commit()
        return is_empty
