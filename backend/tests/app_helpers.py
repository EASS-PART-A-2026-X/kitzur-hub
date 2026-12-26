"""Helpers that reach into a running test app: its engine, and lectures stored directly."""

import hashlib
from datetime import UTC, datetime

from fastapi import FastAPI
from fastapi.testclient import TestClient
from kitzur_contracts.enums import SpeakerRole
from sqlalchemy import Engine
from sqlmodel import Session

from app.models.lecture import Lecture, Segment, SourceFormat
from app.search.index import index_lecture
from app.search.retrieve import search_segments


def engine_of(client: TestClient) -> Engine:
    """Return the app's database engine.

    Args:
        client: App test client.

    Returns:
        The engine created during lifespan startup.
    """
    assert isinstance(client.app, FastAPI)
    return client.app.state.services.engine


def add_lecture(
    engine: Engine, course_id: int, texts: list[str], *, title: str = "שיעור", index: bool = True
) -> int:
    """Store a lecture with one lecturer segment per text, one minute apart.

    Args:
        engine: Database engine.
        course_id: Parent course.
        texts: Segment texts.
        title: Lecture title.
        index: Also write its search index rows.

    Returns:
        The new lecture id.
    """
    segments = [
        Segment(start_sec=60.0 * i, end_sec=60.0 * i + 50, speaker=SpeakerRole.LECTURER, text=t)
        for i, t in enumerate(texts)
    ]
    with Session(engine) as session:
        lecture = Lecture(
            title=title,
            course_id=course_id,
            source_format=SourceFormat.TEXT,
            segments=segments,
            duration_sec=60.0 * len(texts),
            sha256=hashlib.sha256((title + "".join(texts)).encode()).hexdigest(),
            created_at=datetime.now(UTC),
        )
        session.add(lecture)
        session.flush()
        if index:
            index_lecture(session, lecture)
        session.commit()
        assert lecture.id is not None
        return lecture.id


def search(engine: Engine, course_id: int, query: str, **kwargs: int) -> list[tuple[int, int]]:
    """Run a search and return ``(lecture_id, seg_index)`` per hit.

    Args:
        engine: Database engine.
        course_id: Course to search in.
        query: Question.
        **kwargs: Extra ``search_segments`` options.

    Returns:
        Hits in rank order.
    """
    with Session(engine) as session:
        return [
            (h.lecture_id, h.seg_index)
            for h in search_segments(session, course_id, query, **kwargs)
        ]
