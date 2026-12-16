"""Filling an eval database: a course, its indexed lectures, past exams and confirmed template."""

from dataclasses import dataclass
from pathlib import PurePath

from app.importers import build_lecture
from app.materials import extract_plain, text_sha256
from app.models.common import saved_id
from app.models.course import Course
from app.models.exam_template import ExamTemplate
from app.models.material import Material, MaterialKind
from app.queue.settings import utcnow
from app.search.index import index_lecture
from kitzur_contracts.templates import ExamTemplateSpec
from sqlalchemy import Engine
from sqlmodel import Session, select

from evals import ROOT, messages
from evals.types import UTF8, CourseSpec


class CaseFailed(Exception):
    """The case cannot run or its job failed; the message names the reason."""


@dataclass(frozen=True)
class SeededCourse:
    """The ids a seeded course database was given.

    Attributes:
        course_id: The course every row belongs to.
        lecture_files: Lecture file name by lecture id.
    """

    course_id: int
    lecture_files: dict[int, str]


def past_exam_texts(course: CourseSpec) -> list[str]:
    """Return the text of every past exam the course lists, as the backend extracts it."""
    return [extract_plain((ROOT / ref.path).read_bytes()).text for ref in course.past_exams]


def seed_course(engine: Engine, course: CourseSpec) -> SeededCourse:
    """Insert the course and its lectures, indexed for search (chunks not yet embedded)."""
    with Session(engine) as session:
        row = Course(name=course.name, code=course.code, semester=course.semester)
        session.add(row)
        session.flush()
        course_id = saved_id(row.id, "course")
        files: dict[int, str] = {}
        for relative in course.lectures:
            files[add_lecture(session, course_id, relative)] = PurePath(relative).name
        session.commit()
        return SeededCourse(course_id, files)


def add_lecture(session: Session, course_id: int, relative: str) -> int:
    """Import a transcript file into the course, indexed for search, without committing.

    Args:
        session: An open session on the case or template database.
        course_id: The course the lecture belongs to.
        relative: The transcript path, relative to the repository root.

    Returns:
        The new lecture's id.
    """
    path = ROOT / relative
    lecture = build_lecture(course_id, path.name, path.read_bytes())
    session.add(lecture)
    session.flush()
    index_lecture(session, lecture)
    return saved_id(lecture.id, "lecture")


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


def seed_case(
    engine: Engine, course: CourseSpec, case_id: str, exams: list[str], template: str | None
) -> None:
    """Add a case's past exams and, when it needs one, its confirmed template.

    Args:
        engine: The case's database, holding one seeded course.
        course: The course's sources.
        case_id: The case, for error messages.
        exams: File names of the past exams to load, in the order given.
        template: Path of a template to store as confirmed, or None.
    """
    with Session(engine) as session:
        course_id = saved_id(session.exec(select(Course.id)).one(), "course")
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
