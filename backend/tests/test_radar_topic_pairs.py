"""Radar topics group by the same rule as the frontend's topic filter (shared cases)."""

import json
from datetime import UTC, datetime
from pathlib import Path

import pytest
from kitzur_contracts.enums import RadarSignalKind
from sqlalchemy import Engine
from sqlmodel import Session

from app.models.course import Course
from app.models.lecture_analysis import RadarHit
from app.radar_weights import course_radar_weights
from tests.conftest import COURSE
from tests.lecture_analysis_helpers import QUIET, add_transcript

# Also read by frontend/tests/course-radar.test.tsx, so neither side can change its key alone.
PAIRS = json.loads(
    (Path(__file__).parent / "fixtures" / "radar_topic_pairs.json").read_text(encoding="utf-8")
)


@pytest.mark.parametrize("pair", PAIRS, ids=lambda pair: repr(pair["topics"]))
def test_topics_group_as_the_shared_cases_say(engine: Engine, pair: dict) -> None:
    """Two hits count as one weighted topic exactly when the shared case says so."""
    with Session(engine) as session:
        course = Course(**COURSE)
        session.add(course)
        session.commit()
        assert course.id is not None
        lecture_id = add_transcript(engine, course.id, QUIET)
        for index, topic in enumerate(pair["topics"]):
            session.add(
                RadarHit(
                    course_id=course.id,
                    lecture_id=lecture_id,
                    segment_index=index,
                    start_sec=0.0,
                    quote="quote",
                    topic=topic,
                    reason="reason",
                    signal_kind=RadarSignalKind.EMPHASIS,
                    created_at=datetime.now(UTC),
                )
            )
        session.commit()
        weights = course_radar_weights(session, course.id)
    assert (len(weights) == 1) is pair["same"]
