"""Stage 3.10a: radar hits lead mock exam excerpts and reach the generator as topic weights."""

from datetime import UTC, datetime

from fastapi.testclient import TestClient
from kitzur_contracts.enums import RadarSignalKind
from sqlalchemy import Engine
from sqlmodel import Session

from app.models.lecture_analysis import RadarHit
from tests.mock_exam_helpers import generate, happy_ai, setup_course
from tests.test_search import add_lecture, engine_of

GENERATE = "/exams/generate-question"
SECOND_LECTURE = ["welcome everyone", "remember the base cases of the bag table"]


def _radar(engine: Engine, course_id: int, lecture_id: int, index: int, topic: str) -> None:
    """Save one radar hit on a segment."""
    with Session(engine) as session:
        session.add(
            RadarHit(
                course_id=course_id,
                lecture_id=lecture_id,
                segment_index=index,
                start_sec=60.0 * index,
                quote="quote",
                topic=topic,
                reason="reason",
                signal_kind=RadarSignalKind.EXPLICIT_EXAM,
                created_at=datetime.now(UTC),
            )
        )
        session.commit()


def test_without_radar_hits_requests_carry_no_hints(client: TestClient, course_id: int) -> None:
    """A course nobody analyzed generates exactly as before: no radar hints."""
    lecture_id = setup_course(client, course_id)
    ai = happy_ai(lecture_id)

    assert generate(client, course_id, ai)["status"] == "done"

    assert [body["radar_hints"] for body in ai.bodies(GENERATE)] == [[]] * 4


def test_radar_moments_lead_the_excerpts_and_weights_reach_the_generator(
    client: TestClient, course_id: int
) -> None:
    """Matching radar segments come first, once each; every request gets the topic weights."""
    lecture_id = setup_course(client, course_id)
    engine = engine_of(client)
    second = add_lecture(engine, course_id, SECOND_LECTURE, title="Lecture 2")
    _radar(engine, course_id, lecture_id, 0, "knapsack")
    _radar(engine, course_id, second, 1, "Knapsack")
    _radar(engine, course_id, second, 0, "huffman codes")
    ai = happy_ai(lecture_id)

    assert generate(client, course_id, ai)["status"] == "done"

    q1, q2, q3, q4 = ai.bodies(GENERATE)
    keys = [(e["lecture_id"], e["segment_index"]) for e in q1["excerpts"]]
    assert keys[:2] == [(lecture_id, 0), (second, 1)]
    assert len(keys) == len(set(keys))
    assert q1["excerpts"][1]["text"] == SECOND_LECTURE[1]
    assert q1["excerpts"][1]["timestamp"] == "01:00"
    assert (second, 1) not in [(e["lecture_id"], e["segment_index"]) for e in q3["excerpts"]]
    assert (q4["excerpts"][0]["lecture_id"], q4["excerpts"][0]["segment_index"]) == (second, 0)
    hints = [(h["topic"], h["hit_count"], h["weight"]) for h in q1["radar_hints"]]
    assert hints == [("knapsack", 2, 1.0), ("huffman codes", 1, 0.5)]
    assert q1["radar_hints"] == q2["radar_hints"] == q3["radar_hints"] == q4["radar_hints"]
