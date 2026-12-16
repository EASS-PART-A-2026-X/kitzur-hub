"""Reading the committed eval datasets: one folder per course under ``evals/datasets/``."""

from pathlib import Path

from pydantic import BaseModel, TypeAdapter

from evals import ROOT, messages
from evals.types import UTF8, CourseSpec, RadarCase

DATASETS = ROOT / "evals" / "datasets"
RECORDINGS = ROOT / "evals" / "recordings"
COURSE_FILE = "course.json"
RADAR_CASES_FILE = "radar_cases.json"


class UnknownCourse(ValueError):
    """``--course`` named a course with no dataset folder."""


def load_courses(only: str | None = None) -> list[CourseSpec]:
    """Read every course's ``course.json``, sorted by slug, or just the one asked for.

    Args:
        only: A course slug to keep, or None for all.

    Returns:
        The courses.

    Raises:
        UnknownCourse: ``only`` matches no course.
    """
    courses = [
        CourseSpec.model_validate_json(path.read_text(UTF8))
        for path in sorted(DATASETS.glob(f"*/{COURSE_FILE}"))
    ]
    if only is None:
        return courses
    chosen = [course for course in courses if course.slug == only]
    if not chosen:
        known = ", ".join(course.slug for course in courses)
        raise UnknownCourse(messages.UNKNOWN_COURSE.format(slug=only, known=known))
    return chosen


def load_cases[M: BaseModel](course: CourseSpec, file: str, model: type[M]) -> list[M]:
    """Read one suite's cases for a course; a course without the file has no such cases.

    Args:
        course: The course.
        file: The cases file name inside the course folder.
        model: The case model.

    Returns:
        The cases in file order.
    """
    path: Path = DATASETS / course.slug / file
    if not path.is_file():
        return []
    return TypeAdapter(list[model]).validate_json(path.read_text(UTF8))


def load_radar_cases(course: CourseSpec) -> list[RadarCase]:
    """Read a course's radar cases; a course without the file has none."""
    return load_cases(course, RADAR_CASES_FILE, RadarCase)
