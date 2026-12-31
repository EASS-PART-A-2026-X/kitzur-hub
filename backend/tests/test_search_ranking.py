"""Characterization: search returns the same hits, order and excerpts over the real demo lectures.

The expected values were recorded from the search code before the R3 rewrite of its SQL,
constants and helpers. Excerpts are compared by digest to keep the file short. The fourth query was
recorded again when "ואימג'", which no segment holds, began to match "אימג'" (segments 304, 262).
The third query's digest was recorded again when a name in one of its excerpts was redacted.
Five of the seven were recorded again on 2026-12-29, when a student's segment began to bring the
lecturer's reply after the hits; the hits themselves and their order did not change.
"""

import hashlib
from collections.abc import Iterator

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import update
from sqlmodel import Session, col, select

from app.main import create_app
from app.models.course import Course
from app.models.lecture import Lecture
from app.search.retrieve import search_segments
from app.seed import ALG_COURSE

QUERIES = (
    "מה המרצה אמר על דוקר?",
    "איך עובד git branch",
    "מה זה AI",
    "קונטיינר ואימג'",
    "שאלה על בדיקות ו-pytest",
    "פרויקט סיום הגשה",
)


@pytest.fixture
def seeded(db_url: str) -> Iterator[TestClient]:
    """Yield a client whose database holds the seeded EASS course and lectures only.

    Developer note: FTS5 ranks with corpus-wide statistics, so the Algorithms 1 demo lectures
    (added after these values were recorded) would shift the scores. Deleting that course
    restores the corpus the expected values describe. The API refuses to delete a demo course,
    so its mark is cleared first.
    """
    with TestClient(create_app(db_url, seed_demo=True, start_workers=False)) as test_client:
        courses = test_client.get("/courses").json()
        demo = next(c["id"] for c in courses if c["code"] == ALG_COURSE.code)
        assert isinstance(test_client.app, FastAPI)
        with Session(test_client.app.state.services.engine) as session:
            session.exec(update(Course).where(col(Course.id) == demo).values(is_demo=False))
            session.commit()
        assert test_client.delete(f"/courses/{demo}").status_code == 204
        yield test_client


def run(client: TestClient, query: str, *, second_lecture_only: bool = False) -> list[object]:
    """Search the demo course and summarize the hits.

    Args:
        client: Client over the seeded database.
        query: The question.
        second_lecture_only: Scope the search to the second demo lecture.

    Returns:
        ``[(lecture position, seg_index), ...]`` plus a digest of the excerpts.
    """
    assert isinstance(client.app, FastAPI)
    with Session(client.app.state.services.engine) as session:
        lectures = list(session.exec(select(Lecture).order_by(Lecture.id)))
        position = {lec.id: n for n, lec in enumerate(lectures)}
        scope = lectures[1].id if second_lecture_only else None
        hits = search_segments(session, lectures[0].course_id, query, lecture_id=scope)
    digest = hashlib.sha256("\x00".join(h.excerpt for h in hits).encode()).hexdigest()[:16]
    return [[(position[h.lecture_id], h.seg_index) for h in hits], digest]


def test_ranking_unchanged(seeded: TestClient) -> None:
    """Six fixed queries, course-wide, rank exactly as recorded."""
    assert [run(seeded, q) for q in QUERIES] == EXPECTED


def test_lecture_scope_unchanged(seeded: TestClient) -> None:
    """A lecture-scoped search ranks exactly as recorded."""
    assert run(seeded, QUERIES[1], second_lecture_only=True) == EXPECTED_SCOPED


EXPECTED: list[object] = [
    [
        [(1, 176), (1, 746), (1, 740), (1, 85), (1, 627), (1, 747), (1, 741)],
        "653807f29096990c",
    ],
    [
        [(0, 219), (0, 222), (1, 581), (1, 1029), (0, 29), (0, 223), (0, 30)],
        "2ac4d253eaa3a815",
    ],
    [[(0, 3), (0, 4), (0, 5), (0, 16), (0, 17)], "150ab042da7241f4"],
    [[(0, 251), (0, 304), (0, 290), (0, 262), (0, 294)], "759e95f4bf7d9568"],
    [
        [(1, 582), (0, 309), (1, 250), (1, 59), (0, 45), (1, 583), (0, 310), (1, 251), (0, 46)],
        "be4485d068292f31",
    ],
    [[(1, 534), (0, 320), (1, 535), (0, 321), (1, 89), (1, 90)], "df9c02258335d207"],
]
EXPECTED_SCOPED: list[object] = [
    [(1, 581), (1, 1029), (1, 330), (1, 58), (1, 91), (1, 331), (1, 59), (1, 92)],
    "b5a76ec7ad344211",
]
