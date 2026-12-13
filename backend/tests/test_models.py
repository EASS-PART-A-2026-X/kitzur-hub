"""Schema validation tests: limits, extra fields and PATCH null handling."""

from datetime import UTC, datetime

import pytest
from kitzur_contracts.enums import SpeakerRole
from pydantic import ValidationError
from sqlmodel import Session, SQLModel

from app.db import make_engine
from app.models.course import Course, CourseCreate, CourseUpdate
from app.models.lecture import Lecture, Segment, SourceFormat
from app.models.task import TaskCreate, TaskUpdate

VALID_COURSE = {"name": "אוטומטים ושפות פורמליות", "code": "62208", "semester": "2027A"}


def test_course_create_accepts_valid_body_and_strips_whitespace() -> None:
    """Valid input passes and surrounding whitespace is removed."""
    course = CourseCreate(**{**VALID_COURSE, "name": "  EASS  "})
    assert course.name == "EASS"


@pytest.mark.parametrize(
    "override",
    [
        {"name": ""},
        {"name": "x" * 81},
        {"code": "x" * 21},
        {"unknown": "field"},
        {"exam_date": "not-a-date"},
    ],
)
def test_course_create_rejects_invalid_body(override: dict) -> None:
    """Empty, too long, unknown or mistyped fields are rejected."""
    with pytest.raises(ValidationError):
        CourseCreate(**{**VALID_COURSE, **override})


def test_update_allows_null_only_for_nullable_fields() -> None:
    """Explicit null clears a nullable field but is rejected for a required one."""
    assert CourseUpdate(exam_date=None).model_fields_set == {"exam_date"}
    with pytest.raises(ValidationError, match="name cannot be null"):
        CourseUpdate(name=None)


def test_update_rejects_typo_instead_of_ignoring_it() -> None:
    """A misspelled field is a 422, not a silent no-op."""
    with pytest.raises(ValidationError):
        TaskUpdate(titel="typo")


def test_task_weight_is_bounded() -> None:
    """weight_pct must stay within 0..100."""
    with pytest.raises(ValidationError):
        TaskCreate(title="EX1", weight_pct=101)


def test_segment_rejects_negative_time_and_unknown_speaker() -> None:
    """Segments only accept non-negative times and the anonymized speaker roles."""
    with pytest.raises(ValidationError):
        Segment(start_sec=-1, end_sec=0, speaker=SpeakerRole.LECTURER, text="שלום")
    with pytest.raises(ValidationError):
        Segment(start_sec=0, end_sec=1, speaker="Dana", text="שלום")


def test_segments_round_trip_as_models(db_url: str) -> None:
    """A stored lecture reads its transcript back as Segment models with English roles."""
    engine = make_engine(db_url)
    SQLModel.metadata.create_all(engine)
    segment = Segment(start_sec=0, end_sec=5, speaker=SpeakerRole.LECTURER, text="שלום")
    with Session(engine) as session:
        course = Course(name="EASS", code="EASS-1", semester="2027A")
        session.add(course)
        session.flush()
        assert course.id is not None
        lecture = Lecture(
            course_id=course.id,
            title="שיעור",
            source_format=SourceFormat.TEXT,
            segments=[segment],
            duration_sec=5,
            sha256="0" * 64,
            created_at=datetime.now(UTC),
        )
        session.add(lecture)
        session.commit()
        lecture_id = lecture.id

    with Session(engine) as session:
        stored = session.get(Lecture, lecture_id)
        assert stored is not None
        assert stored.segments == [segment]
        assert stored.segments[0].speaker is SpeakerRole.LECTURER
    engine.dispose()
